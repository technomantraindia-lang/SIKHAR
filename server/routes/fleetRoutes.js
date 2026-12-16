import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fleetDataPath = path.join(__dirname, '../data/fleet.json');

// Helper to read fleet data
function getFleetData() {
  const raw = fs.readFileSync(fleetDataPath, 'utf-8');
  return JSON.parse(raw);
}

// Helper to write fleet data
function saveFleetData(data) {
  fs.writeFileSync(fleetDataPath, JSON.stringify(data, null, 2), 'utf-8');
}

function normalizePlate(value) {
  return String(value || '').trim().toUpperCase().replace(/\s+/g, '');
}

function normalizeFuelType(value, modelName = '') {
  const upper = String(value || '').trim().toUpperCase();
  if (upper === 'CNG') return 'CNG';
  if (upper === 'EV') return 'EV';
  return String(modelName || '').toLowerCase().includes('cng') ? 'CNG' : 'EV';
}

function slugifyCategory(name) {
  const slug = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug ? `cat-${slug}` : `cat-${Date.now()}`;
}

function getNormalizedCategories(data) {
  const map = new Map();
  const vehicles = Array.isArray(data.vehicles) ? data.vehicles : [];

  const registerCategory = (rawName, rawType, existingId = null) => {
    const cleanName = String(rawName || '').trim();
    if (!cleanName) return;
    const key = cleanName.toLowerCase();
    const type = normalizeFuelType(rawType, cleanName);
    if (!map.has(key)) {
      map.set(key, {
        id: existingId || slugifyCategory(cleanName),
        name: cleanName,
        type,
        vehicleCount: 0
      });
    }
  };

  if (Array.isArray(data.categories)) {
    data.categories.forEach((cat) => {
      registerCategory(cat?.name, cat?.type, cat?.id);
    });
  }

  vehicles.forEach((v) => {
    const catName = String(v?.category || v?.model || '').trim();
    if (!catName) return;
    registerCategory(catName, v?.type);
    const entry = map.get(catName.toLowerCase());
    if (entry) {
      entry.vehicleCount += 1;
    }
  });

  return Array.from(map.values());
}

function upsertCategoryRecord(data, rawName, rawType) {
  const cleanName = String(rawName || '').trim();
  if (!cleanName) return null;
  const fuelType = normalizeFuelType(rawType, cleanName);
  if (!Array.isArray(data.categories)) {
    data.categories = getNormalizedCategories(data).map(({ id, name, type }) => ({ id, name, type }));
  }
  const existing = data.categories.find(
    (c) => String(c?.name || '').trim().toLowerCase() === cleanName.toLowerCase()
  );
  if (existing) {
    if (rawType) existing.type = fuelType;
    return existing;
  }
  const created = {
    id: slugifyCategory(cleanName),
    name: cleanName,
    type: fuelType,
    createdAt: new Date().toISOString()
  };
  data.categories.push(created);
  return created;
}

function recalculateFleetMetrics(data) {
  const vehicles = Array.isArray(data.vehicles) ? data.vehicles : [];
  data.summary = data.summary || {};
  data.summary.totalFleet = vehicles.length;
  data.summary.metrics = data.summary.metrics || {};
  const setMetric = (key, label, value) => {
    data.summary.metrics[key] = { ...(data.summary.metrics[key] || {}), label, value };
  };
  setMetric('totalFleet', 'Total Fleet', vehicles.length);
  setMetric('onRoad', 'On Road', vehicles.filter((v) => v.status === 'On Road' || v.status === 'Allocated').length);
  setMetric('atWorkshop', 'At Workshop', vehicles.filter((v) => v.status === 'At Workshop').length);
  setMetric('readyToDeploy', 'Ready to Deploy', vehicles.filter((v) => v.status === 'Ready to Deploy').length);
  setMetric('breakdown', 'Breakdown', vehicles.filter((v) => v.status === 'Breakdown').length);
}

// GET /api/fleet - Returns full Fleet Control Tower state
router.get('/', (req, res) => {
  try {
    const data = getFleetData();
    const { status, search, category } = req.query;

    let filteredVehicles = Array.isArray(data.vehicles) ? data.vehicles : [];

    if (status && status !== 'all') {
      const normalizedStatus = status.toLowerCase();
      filteredVehicles = filteredVehicles.filter((v) => {
        const s = String(v.status || '');
        const sLower = s.toLowerCase();
        return (
          sLower.includes(normalizedStatus) ||
          (normalizedStatus === 'onroad' && (s === 'On Road' || s === 'Allocated')) ||
          (normalizedStatus === 'allocated' && (s === 'Allocated' || v.allocatedUntil)) ||
          (normalizedStatus === 'workshop' && s === 'At Workshop') ||
          (normalizedStatus === 'ready' && s === 'Ready to Deploy') ||
          (normalizedStatus === 'breakdown' && s === 'Breakdown') ||
          (normalizedStatus === 'nonops' && (s.includes('Non-Ops') || s.includes('Leave')))
        );
      });
    }

    if (category && category !== 'all') {
      const normalizedCategory = String(category).trim().toLowerCase();
      filteredVehicles = filteredVehicles.filter((v) => {
        const vCat = String(v.category || v.model || '').trim().toLowerCase();
        return vCat === normalizedCategory;
      });
    }

    if (search) {
      const query = String(search).toLowerCase();
      filteredVehicles = filteredVehicles.filter((v) =>
        String(v.registration || '').toLowerCase().includes(query) ||
        String(v.driver || '').toLowerCase().includes(query) ||
        String(v.location || '').toLowerCase().includes(query) ||
        String(v.model || '').toLowerCase().includes(query) ||
        String(v.category || '').toLowerCase().includes(query)
      );
    }

    const categories = getNormalizedCategories(data);

    return res.json({
      success: true,
      data: {
        ...data,
        categories,
        vehicles: filteredVehicles
      }
    });
  } catch (error) {
    console.error('Fleet read error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load fleet data.' });
  }
});

// GET /api/fleet/categories - List saved vehicle categories with fuel type & counts
router.get('/categories', (req, res) => {
  try {
    const data = getFleetData();
    const categories = getNormalizedCategories(data);
    return res.json({ success: true, categories });
  } catch (error) {
    console.error('Error loading categories:', error);
    return res.status(500).json({ success: false, message: 'Failed to load vehicle categories.' });
  }
});

// POST /api/fleet/categories - Create a new vehicle category (EV or CNG)
router.post('/categories', (req, res) => {
  try {
    const data = getFleetData();
    const cleanName = String(req.body?.name || '').trim();
    const rawType = String(req.body?.type || '').trim().toUpperCase();

    if (!cleanName) {
      return res.status(400).json({ success: false, message: 'Category name is required.' });
    }
    if (rawType !== 'EV' && rawType !== 'CNG') {
      return res.status(400).json({ success: false, message: 'Category fuel type must be EV or CNG.' });
    }

    const existingList = getNormalizedCategories(data);
    const duplicate = existingList.find((c) => c.name.toLowerCase() === cleanName.toLowerCase());
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: `Category "${duplicate.name}" already exists.`
      });
    }

    const created = upsertCategoryRecord(data, cleanName, rawType);
    saveFleetData(data);

    return res.status(201).json({
      success: true,
      message: `Category "${created.name}" (${created.type}) created.`,
      category: created,
      categories: getNormalizedCategories(data)
    });
  } catch (error) {
    console.error('Error creating category:', error);
    return res.status(500).json({ success: false, message: 'Failed to create category.' });
  }
});

// PUT /api/fleet/categories/:id - Rename an existing vehicle category and sync its vehicles
router.put('/categories/:id', (req, res) => {
  try {
    const data = getFleetData();
    const targetId = String(req.params.id || '').trim();
    const cleanName = String(req.body?.name || '').trim();
    const oldNameParam = String(req.body?.oldName || '').trim();

    if (!cleanName) {
      return res.status(400).json({ success: false, message: 'Category name is required.' });
    }

    if (!Array.isArray(data.categories)) {
      data.categories = getNormalizedCategories(data).map(({ id, name, type }) => ({ id, name, type }));
    }

    const catIndex = data.categories.findIndex(
      (c) =>
        String(c?.id || '').trim().toLowerCase() === targetId.toLowerCase() ||
        (oldNameParam && String(c?.name || '').trim().toLowerCase() === oldNameParam.toLowerCase())
    );

    const existingList = getNormalizedCategories(data);
    const matchedNormalized =
      catIndex !== -1
        ? data.categories[catIndex]
        : existingList.find(
            (c) =>
              String(c.id || '').toLowerCase() === targetId.toLowerCase() ||
              (oldNameParam && c.name.toLowerCase() === oldNameParam.toLowerCase())
          );

    if (!matchedNormalized) {
      return res.status(404).json({ success: false, message: 'Category not found.' });
    }

    const previousName = matchedNormalized.name;
    const duplicate = existingList.find(
      (c) =>
        c.name.toLowerCase() === cleanName.toLowerCase() &&
        c.name.toLowerCase() !== previousName.toLowerCase()
    );
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: `Category "${duplicate.name}" already exists.`
      });
    }

    const updatedType = req.body?.type
      ? normalizeFuelType(req.body.type, cleanName)
      : matchedNormalized.type;

    if (catIndex !== -1) {
      data.categories[catIndex].name = cleanName;
      data.categories[catIndex].type = updatedType;
    } else {
      data.categories.push({
        id: matchedNormalized.id || slugifyCategory(cleanName),
        name: cleanName,
        type: updatedType,
        createdAt: new Date().toISOString()
      });
    }

    // Sync all vehicles belonging to this category
    (data.vehicles || []).forEach((v) => {
      const vCat = String(v.category || v.model || '').trim();
      if (vCat.toLowerCase() === previousName.toLowerCase()) {
        v.category = cleanName;
        if (!v.model || String(v.model).trim().toLowerCase() === previousName.toLowerCase()) {
          v.model = cleanName;
        }
        if (req.body?.type) {
          v.type = updatedType;
        }
      }
    });

    saveFleetData(data);

    return res.json({
      success: true,
      message: `Category renamed to "${cleanName}".`,
      category: { id: matchedNormalized.id, name: cleanName, type: updatedType },
      categories: getNormalizedCategories(data)
    });
  } catch (error) {
    console.error('Error updating category:', error);
    return res.status(500).json({ success: false, message: 'Failed to update category.' });
  }
});

// GET /api/fleet/vehicles/:id - Returns single vehicle details
router.get('/vehicles/:id', (req, res) => {
  try {
    const data = getFleetData();
    const vehicleId = req.params.id.toUpperCase().replace(/\s+/g, '');
    let vehicle = data.vehicles.find(v => 
      (v.id || '').toUpperCase().replace(/\s+/g, '') === vehicleId || 
      (v.registration || '').toUpperCase().replace(/\s+/g, '') === vehicleId
    );

    if (!vehicle) {
      // Auto-fallback: check if this vehicle is assigned to a driver or active assignment
      let driverName = 'Unassigned';
      let driverPhone = '—';
      let model = 'TATA TIAGO EV';
      let type = 'EV';
      let status = 'On Road';

      try {
        const driversPath = path.join(__dirname, '../data/drivers.json');
        if (fs.existsSync(driversPath)) {
          const dData = JSON.parse(fs.readFileSync(driversPath, 'utf8'));
          const matchedDriver = (dData.drivers || []).find(d => 
            (d.vehicle?.registration || '').toUpperCase().replace(/\s+/g, '') === vehicleId
          );
          if (matchedDriver) {
            driverName = matchedDriver.name || 'Assigned Driver';
            driverPhone = matchedDriver.phone || '—';
            model = matchedDriver.vehicle?.model || model;
            type = matchedDriver.vehicle?.type || type;
            status = 'On Road';
          }
        }
      } catch (e) {}

      // Create fallback vehicle record and persist to fleet master
      const fallbackVehicle = {
        id: vehicleId,
        registration: vehicleId,
        model,
        type,
        connectorType: type === 'EV' ? 'CCS2 Fast Charge / Type 2' : 'Standard CNG Valve',
        driver: driverName,
        driverPhone,
        driverStatus: driverName !== 'Unassigned' ? `Assigned (${driverName})` : 'Available in Yard',
        status,
        location: 'Vadodara Hub',
        hub: 'Vadodara Hub',
        since: 'Active Assignment',
        duration: 'Dedicated Fleet',
        nextAction: 'Monitor Telemetry',
        actionType: 'VIEW_TELEMETRY',
        odometer: '100 km',
        battery: type === 'EV' ? '88%' : 'Full',
        health: 'Healthy',
        healthStatus: 'good',
        service: 'Next service · 30 Dec 2026',
        permit: 'Valid · 31 Dec 2026',
        insurance: 'Valid · 31 Dec 2026',
        fitness: 'Valid · 31 Dec 2027',
        puc: type === 'EV' ? 'Exempt (EV)' : 'Valid · 30 Jun 2027',
        chassis: 'MAT612034NJB99123',
        lender: 'Commercial Fleet Finance',
        monthlyEmi: '₹15000',
        challansCount: 0,
        challansAmount: '₹0',
        dailyRentRate: '₹500',
        notes: `Auto-registered fleet asset ${vehicleId} from active driver assignment.`,
        assignmentHistory: driverName !== 'Unassigned' ? [{
          driver: driverName,
          shiftType: 'Dedicated Lease',
          fromDate: '05/11/2026',
          toDate: 'Present',
          handoverKm: '100 km',
          status: 'Active',
          reason: 'Active driver assignment'
        }] : []
      };

      data.vehicles.push(fallbackVehicle);
      if (data.summary?.metrics?.totalFleet) {
        data.summary.metrics.totalFleet.value = data.vehicles.length;
      }
      try { saveFleetData(data); } catch (e) {}
      vehicle = fallbackVehicle;
    }

    return res.json({ success: true, vehicle });
  } catch (err) {
    console.error('Vehicle detail error:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve vehicle details.' });
  }
});

// POST /api/fleet/vehicles/bulk - Creates N blank/editable vehicle cards under a category
router.post('/vehicles/bulk', (req, res) => {
  try {
    const data = getFleetData();
    const payload = req.body || {};
    const rawCategory = String(payload.categoryName || payload.model || '').trim();
    const rawCount = parseInt(payload.count, 10);

    if (!rawCategory) {
      return res.status(400).json({ success: false, message: 'Vehicle category is required.' });
    }
    if (!Number.isInteger(rawCount) || rawCount < 1 || rawCount > 50) {
      return res.status(400).json({ success: false, message: 'Vehicle count must be between 1 and 50.' });
    }

    const savedCategories = getNormalizedCategories(data);
    const matchedCat = savedCategories.find(
      (c) => c.name.toLowerCase() === rawCategory.toLowerCase()
    );
    const fuelType = payload.type
      ? normalizeFuelType(payload.type, rawCategory)
      : (matchedCat?.type || normalizeFuelType('', rawCategory));

    upsertCategoryRecord(data, rawCategory, fuelType);

    const items = Array.isArray(payload.items) ? payload.items : [];
    const seenNewPlates = new Set();
    const existingPlates = new Set(
      (data.vehicles || [])
        .map((v) => normalizePlate(v.registration))
        .filter(Boolean)
    );

    const ts = Date.now();
    const createdVehicles = [];

    for (let i = 0; i < rawCount; i++) {
      const item = items[i] || {};
      const plate = normalizePlate(item.registration);
      if (plate) {
        if (existingPlates.has(plate) || seenNewPlates.has(plate)) {
          return res.status(409).json({
            success: false,
            message: `Duplicate registration number "${plate}" found.`
          });
        }
        seenNewPlates.add(plate);
      }

      createdVehicles.push({
        id: `VEH-${ts}-${i + 1}`,
        registration: plate,
        category: rawCategory,
        model: rawCategory,
        type: fuelType,
        connectorType: '',
        driver: 'Unassigned',
        driverPhone: '',
        driverStatus: '',
        status: '',
        location: '',
        hub: '',
        since: 'Just added',
        duration: '',
        nextAction: '',
        actionType: '',
        odometer: item.odometer ? `${Number(String(item.odometer).replace(/[^0-9.]/g, '')) || 0} km` : '',
        battery: '',
        health: '',
        healthStatus: '',
        service: '',
        permit: '',
        insurance: '',
        fitness: '',
        puc: '',
        chassis: String(item.chassis || '').trim().toUpperCase(),
        lender: '',
        monthlyEmi: '',
        challansCount: 0,
        challansAmount: '',
        dailyRentRate: '',
        notes: String(item.notes || '').trim(),
        assignmentHistory: []
      });
    }

    data.vehicles = [...createdVehicles, ...(data.vehicles || [])];
    recalculateFleetMetrics(data);
    saveFleetData(data);

    return res.status(201).json({
      success: true,
      message: `${createdVehicles.length} ${rawCategory} (${fuelType}) vehicle${createdVehicles.length > 1 ? 's' : ''} added.`,
      vehicles: createdVehicles
    });
  } catch (error) {
    console.error('Error creating vehicles in bulk:', error);
    return res.status(500).json({ success: false, message: 'Failed to create vehicles.' });
  }
});

// POST /api/fleet/vehicles - Registers a new vehicle asset into Vehicle Master
router.post('/vehicles', (req, res) => {
  try {
    const data = getFleetData();
    const newVehicle = req.body || {};
    const regPlate = normalizePlate(newVehicle.registration);
    const categoryName = String(newVehicle.category || newVehicle.model || '').trim();

    if (!categoryName && !regPlate) {
      return res.status(400).json({ success: false, message: 'Category or vehicle registration plate is required.' });
    }

    if (regPlate) {
      const existing = data.vehicles.find(v => normalizePlate(v.registration) === regPlate);
      if (existing) {
        return res.status(409).json({ success: false, message: `Vehicle ${regPlate} is already registered in Vehicle Master.` });
      }
    }

    const resolvedModel = categoryName || 'Fleet Vehicle';
    const fuelType = normalizeFuelType(newVehicle.type, resolvedModel);
    if (categoryName) {
      upsertCategoryRecord(data, categoryName, fuelType);
    }

    const cleanOdo = String(newVehicle.odometer || '').replace(/[^0-9.]/g, '');
    const vehicleRecord = {
      id: regPlate || `VEH-${Date.now()}`,
      registration: regPlate,
      category: categoryName || resolvedModel,
      model: resolvedModel,
      type: fuelType,
      connectorType: newVehicle.connectorType || '',
      driver: newVehicle.driver || 'Unassigned',
      driverPhone: newVehicle.driverPhone || '',
      driverStatus: newVehicle.driver && newVehicle.driver !== 'Unassigned' ? 'Assigned' : '',
      status: newVehicle.status || '',
      location: newVehicle.hub || newVehicle.location || '',
      hub: newVehicle.hub || '',
      since: 'Just added',
      duration: '',
      nextAction: '',
      actionType: '',
      odometer: cleanOdo ? `${Number(cleanOdo).toLocaleString('en-IN')} km` : '',
      battery: newVehicle.battery || '',
      health: '',
      healthStatus: '',
      service: newVehicle.nextService ? `Next service · ${newVehicle.nextService}` : '',
      permit: newVehicle.permitExpiry ? `Valid · ${newVehicle.permitExpiry}` : '',
      insurance: newVehicle.insuranceExpiry ? `Valid · ${newVehicle.insuranceExpiry}` : '',
      fitness: newVehicle.fitnessExpiry ? `Valid · ${newVehicle.fitnessExpiry}` : '',
      puc: newVehicle.pucExpiry ? `Valid · ${newVehicle.pucExpiry}` : '',
      chassis: String(newVehicle.chassis || '').trim().toUpperCase(),
      lender: newVehicle.lender || '',
      monthlyEmi: newVehicle.monthlyEmi ? (String(newVehicle.monthlyEmi).startsWith('₹') ? newVehicle.monthlyEmi : `₹${newVehicle.monthlyEmi}`) : '',
      challansCount: 0,
      challansAmount: '',
      dailyRentRate: newVehicle.dailyRentRate ? (String(newVehicle.dailyRentRate).startsWith('₹') ? newVehicle.dailyRentRate : `₹${newVehicle.dailyRentRate}`) : '',
      notes: newVehicle.notes || '',
      assignmentHistory:
        newVehicle.driver && newVehicle.driver !== 'Unassigned'
          ? [
              {
                driver: newVehicle.driver,
                shiftType: '24-Hour Dedicated',
                fromDate: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
                toDate: 'Present',
                handoverKm: cleanOdo ? `${cleanOdo} km` : '',
                status: 'Active'
              }
            ]
          : []
    };

    data.vehicles.unshift(vehicleRecord);
    recalculateFleetMetrics(data);

    saveFleetData(data);

    return res.status(201).json({
      success: true,
      message: `Vehicle ${regPlate || resolvedModel} successfully added to Vehicle Master.`,
      vehicle: vehicleRecord
    });
  } catch (error) {
    console.error('Error creating vehicle asset:', error);
    return res.status(500).json({ success: false, message: 'Failed to onboard vehicle asset.' });
  }
});

// PUT /api/fleet/vehicles/:id - Edit an existing vehicle master record
router.put('/vehicles/:id', (req, res) => {
  try {
    const data = getFleetData();
    const vehicleId = String(req.params.id || '').trim().toUpperCase();
    const index = data.vehicles.findIndex(v =>
      String(v.id || '').trim().toUpperCase() === vehicleId ||
      String(v.registration || '').trim().toUpperCase() === vehicleId
    );

    if (index === -1) {
      return res.status(404).json({ success: false, message: 'Vehicle not found.' });
    }

    const input = req.body || {};
    const vehicle = data.vehicles[index];

    if (Object.prototype.hasOwnProperty.call(input, 'registration') && input.registration !== undefined) {
      const nextPlate = normalizePlate(input.registration);
      if (nextPlate) {
        const duplicate = data.vehicles.find(
          (v, idx) => idx !== index && normalizePlate(v.registration) === nextPlate
        );
        if (duplicate) {
          return res.status(409).json({
            success: false,
            message: `Vehicle number ${nextPlate} is already assigned to another vehicle.`
          });
        }
      }
      vehicle.registration = nextPlate;
    }

    const editableFields = [
      'category', 'model', 'type', 'connectorType', 'chassis', 'hub', 'location', 'status',
      'battery', 'lender', 'monthlyEmi', 'dailyRentRate', 'permitExpiry', 'insuranceExpiry',
      'fitnessExpiry', 'pucExpiry', 'driver', 'driverPhone', 'notes'
    ];

    editableFields.forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(input, field) && input[field] !== undefined) {
        vehicle[field] = input[field];
      }
    });

    if (Object.prototype.hasOwnProperty.call(input, 'category') && input.category) {
      vehicle.category = String(input.category).trim();
      if (!Object.prototype.hasOwnProperty.call(input, 'model') || !input.model) {
        vehicle.model = vehicle.category;
      }
    } else if (Object.prototype.hasOwnProperty.call(input, 'model') && input.model) {
      vehicle.model = String(input.model).trim();
      if (!vehicle.category) {
        vehicle.category = vehicle.model;
      }
    }

    if (vehicle.category) {
      upsertCategoryRecord(data, vehicle.category, normalizeFuelType(vehicle.type, vehicle.category));
    }

    vehicle.id = vehicle.id || vehicle.registration || `VEH-${Date.now()}`;
    vehicle.driver = vehicle.driver || 'Unassigned';
    vehicle.driverStatus = vehicle.driver !== 'Unassigned' ? 'Assigned' : '';
    if (Object.prototype.hasOwnProperty.call(input, 'odometer')) {
      const cleanOdo = String(input.odometer || '').replace(/[^0-9.]/g, '');
      vehicle.odometer = cleanOdo ? `${Number(cleanOdo).toLocaleString('en-IN')} km` : '';
    }

    const moneyValue = (value, fallback) => {
      if (value === undefined || value === null) return fallback;
      if (value === '') return '';
      const clean = String(value).replace(/[^0-9.]/g, '');
      return clean ? `₹${Number(clean).toLocaleString('en-IN')}` : '';
    };
    if (Object.prototype.hasOwnProperty.call(input, 'monthlyEmi')) {
      vehicle.monthlyEmi = moneyValue(input.monthlyEmi, vehicle.monthlyEmi || '');
    }
    if (Object.prototype.hasOwnProperty.call(input, 'dailyRentRate')) {
      vehicle.dailyRentRate = moneyValue(input.dailyRentRate, vehicle.dailyRentRate || '');
    }

    const expiryLabel = (value, fallback) => {
      if (value === undefined) return fallback;
      return value ? `Valid · ${value}` : '';
    };
    if (Object.prototype.hasOwnProperty.call(input, 'permitExpiry')) vehicle.permit = expiryLabel(input.permitExpiry, vehicle.permit);
    if (Object.prototype.hasOwnProperty.call(input, 'insuranceExpiry')) vehicle.insurance = expiryLabel(input.insuranceExpiry, vehicle.insurance);
    if (Object.prototype.hasOwnProperty.call(input, 'fitnessExpiry')) vehicle.fitness = expiryLabel(input.fitnessExpiry, vehicle.fitness);
    if (Object.prototype.hasOwnProperty.call(input, 'pucExpiry')) vehicle.puc = expiryLabel(input.pucExpiry, vehicle.puc);
    vehicle.since = 'Updated just now';

    recalculateFleetMetrics(data);

    saveFleetData(data);
    return res.json({
      success: true,
      message: `Vehicle ${vehicle.registration || vehicle.category || vehicle.id} updated successfully.`,
      vehicle
    });
  } catch (error) {
    console.error('Error updating vehicle asset:', error);
    return res.status(500).json({ success: false, message: 'Failed to update vehicle asset.' });
  }
});

// PUT /api/fleet/vehicles/:id/status - Update operational status
router.put('/vehicles/:id/status', (req, res) => {
  try {
    const { status, reason, driver, nextAction } = req.body;
    const vehicleId = req.params.id.toUpperCase();
    const data = getFleetData();

    const vehicle = data.vehicles.find(v =>
      String(v.id || '').toUpperCase() === vehicleId ||
      String(v.registration || '').toUpperCase() === vehicleId
    );
    if (!vehicle) {
      return res.status(404).json({ success: false, message: 'Vehicle not found.' });
    }

    const previousStatus = vehicle.status;
    vehicle.status = status;
    vehicle.since = 'Updated just now';
    if (reason) {
      vehicle.notes = `${vehicle.notes || ''} [Status change: ${previousStatus} → ${status} (${reason}) - ${new Date().toLocaleTimeString('en-IN')}]`;
    }
    if (driver !== undefined) vehicle.driver = driver;
    if (nextAction) vehicle.nextAction = nextAction;

    // Recalculate summary metrics
    data.summary.metrics.onRoad.value = data.vehicles.filter(v => v.status === 'On Road').length;
    data.summary.metrics.atWorkshop.value = data.vehicles.filter(v => v.status === 'At Workshop').length;
    data.summary.metrics.readyToDeploy.value = data.vehicles.filter(v => v.status === 'Ready to Deploy').length;
    data.summary.metrics.breakdown.value = data.vehicles.filter(v => v.status === 'Breakdown').length;

    saveFleetData(data);

    return res.json({
      success: true,
      message: `Vehicle ${vehicleId} status updated to ${status}.`,
      vehicle
    });
  } catch (error) {
    console.error('Error updating vehicle status:', error);
    return res.status(500).json({ success: false, message: 'Failed to update vehicle status.' });
  }
});

// POST /api/fleet/vehicles/:id/action - Executes operational action
router.post('/vehicles/:id/action', (req, res) => {
  try {
    const { actionType, payload } = req.body;
    const vehicleId = req.params.id.toUpperCase();
    const data = getFleetData();

    const vehicleIndex = data.vehicles.findIndex(v =>
      String(v.id || '').toUpperCase() === vehicleId ||
      String(v.registration || '').toUpperCase() === vehicleId
    );
    if (vehicleIndex === -1) {
      return res.status(404).json({ success: false, message: 'Vehicle not found.' });
    }

    const vehicle = data.vehicles[vehicleIndex];

    if (actionType === 'PUT_ON_ROAD') {
      vehicle.status = 'On Road';
      vehicle.since = 'Active now';
      vehicle.duration = 'Ongoing Shift';
      vehicle.nextAction = 'Operating normally';
      vehicle.actionType = 'NORMAL';
      if (payload && payload.driver) {
        vehicle.driver = payload.driver;
        vehicle.driverStatus = 'On Duty';
      }
    } else if (actionType === 'ARRANGE_RECOVERY') {
      vehicle.status = 'Breakdown';
      vehicle.nextAction = 'Recovery dispatched';
      vehicle.actionType = 'ARRANGE_RECOVERY';
      vehicle.notes = `${vehicle.notes || ''} [Recovery tow-truck dispatched at ${new Date().toLocaleTimeString('en-IN')}]`;
    } else if (actionType === 'JOB_CARD' || actionType === 'SEND_TO_WORKSHOP') {
      vehicle.status = 'At Workshop';
      vehicle.nextAction = payload?.jobCardNo ? `Job Card #${payload.jobCardNo}` : 'Job Card #JC-2026-00128';
      vehicle.actionType = 'JOB_CARD';
      vehicle.notes = `${vehicle.notes || ''} [Workshop dispatch: ${payload?.reason || 'Service check'}]`;
    } else if (actionType === 'RETURN_TO_YARD') {
      vehicle.status = 'Ready to Deploy';
      vehicle.nextAction = 'Put on Road';
      vehicle.actionType = 'PUT_ON_ROAD';
      vehicle.location = 'Sikhar Hub Central Yard';
    } else if (actionType === 'RESERVE') {
      vehicle.nextAction = `Reserved for ${payload?.driverName || 'Applicant'} (Expires in 2h)`;
      vehicle.notes = `${vehicle.notes || ''} [Reserved: ${payload?.driverName || 'Driver'} on ${new Date().toLocaleDateString('en-IN')}]`;
    }

    // Recalculate summary metrics
    const onRoadCount = data.vehicles.filter(v => v.status === 'On Road').length;
    const workshopCount = data.vehicles.filter(v => v.status === 'At Workshop').length;
    const readyCount = data.vehicles.filter(v => v.status === 'Ready to Deploy').length;
    const breakdownCount = data.vehicles.filter(v => v.status === 'Breakdown').length;

    data.summary.metrics.onRoad.value = onRoadCount;
    data.summary.metrics.atWorkshop.value = workshopCount;
    data.summary.metrics.readyToDeploy.value = readyCount;
    data.summary.metrics.breakdown.value = breakdownCount;

    saveFleetData(data);

    return res.json({
      success: true,
      message: `Action ${actionType} executed for ${vehicleId}.`,
      vehicle
    });
  } catch (error) {
    console.error('Fleet action error:', error);
    return res.status(500).json({ success: false, message: 'Failed to execute vehicle action.' });
  }
});

// Helper to unassign driver when a vehicle is deleted
function unassignDriverInDriversData(driverName, regPlate) {
  try {
    const driversPath = path.join(__dirname, '../data/drivers.json');
    if (!fs.existsSync(driversPath)) return null;
    const raw = fs.readFileSync(driversPath, 'utf8');
    const driversData = JSON.parse(raw);
    let changed = false;
    let affectedDriverName = null;

    if (Array.isArray(driversData.drivers)) {
      driversData.drivers.forEach(d => {
        const matchesReg = d.vehicle && d.vehicle.registration && 
          d.vehicle.registration.trim().toUpperCase() === regPlate.trim().toUpperCase();
        const matchesName = driverName && d.name && 
          d.name.trim().toLowerCase() === driverName.trim().toLowerCase();

        if (matchesReg || matchesName) {
          affectedDriverName = d.name;
          d.vehicle = null;
          if (d.status === 'On Duty') {
            d.status = 'Ready';
          }
          if (d.deal) {
            d.deal.lastAmendment = new Date().toISOString();
            d.deal.notes = `${d.deal.notes || ''} [Vehicle ${regPlate} deleted on ${new Date().toLocaleDateString('en-IN')}; Driver moved to Standby Pool]`;
          }
          changed = true;
        }
      });
    }

    if (changed) {
      if (driversData.summary) {
        driversData.summary.totalDrivers = driversData.drivers.length;
        driversData.summary.onDuty = driversData.drivers.filter(d => d.status === 'On Duty').length;
        driversData.summary.unassigned = driversData.drivers.filter(d => !d.vehicle || !d.vehicle.registration || d.vehicle.registration === 'Unassigned').length;
      }
      fs.writeFileSync(driversPath, JSON.stringify(driversData, null, 2), 'utf8');
    }
    return affectedDriverName;
  } catch (err) {
    console.warn('Could not unassign driver in drivers data:', err.message);
    return null;
  }
}

// DELETE /api/fleet/vehicles/:id - Admin permanently deletes a vehicle from Vehicle Master (unassigns driver)
router.delete('/vehicles/:id', (req, res) => {
  try {
    const data = getFleetData();
    const vehicleId = String(req.params.id || '').trim().toUpperCase();
    const index = data.vehicles.findIndex(v =>
      String(v.id || '').trim().toUpperCase() === vehicleId || 
      String(v.registration || '').trim().toUpperCase() === vehicleId
    );

    if (index === -1) {
      return res.status(404).json({ success: false, message: 'Vehicle not found.' });
    }

    const [deletedVehicle] = data.vehicles.splice(index, 1);
    const regPlate = deletedVehicle.registration || vehicleId;
    const assignedDriver = deletedVehicle.driver && deletedVehicle.driver !== 'Unassigned' && deletedVehicle.driver !== 'Yard Inventory'
      ? deletedVehicle.driver
      : null;

    // Vice Versa: If vehicle was assigned to a driver, unassign that driver and set them to Standby
    const affectedDriver = unassignDriverInDriversData(assignedDriver, regPlate);

    // Also close any active temporary assignment in assignments.json if present
    try {
      const asgPath = path.join(__dirname, '../data/assignments.json');
      if (fs.existsSync(asgPath)) {
        const asgData = JSON.parse(fs.readFileSync(asgPath, 'utf8'));
        let asgChanged = false;
        if (Array.isArray(asgData.activeAssignments)) {
          for (let i = asgData.activeAssignments.length - 1; i >= 0; i--) {
            const asg = asgData.activeAssignments[i];
            const asgReg = asg.assignedVehicle?.registration || asg.vehicleReg;
            if (asgReg && asgReg.trim().toUpperCase() === regPlate.trim().toUpperCase()) {
              asg.status = 'Terminated';
              asg.returnedAt = new Date().toISOString();
              asg.returnNotes = `Vehicle ${regPlate} deleted by admin.`;
              asgData.activeAssignments.splice(i, 1);
              if (!asgData.history) asgData.history = [];
              asgData.history.unshift(asg);
              asgChanged = true;
            }
          }
        }
        if (Array.isArray(asgData.assignments)) {
          asgData.assignments.forEach(asg => {
            if (asg.assignedVehicle?.registration?.toUpperCase() === regPlate.toUpperCase() && asg.status === 'active') {
              asg.status = 'terminated';
              asg.completedDate = new Date().toISOString();
              asg.notes = `Vehicle ${regPlate} deleted by admin.`;
              asgChanged = true;
            }
          });
        }
        if (asgChanged) {
          fs.writeFileSync(asgPath, JSON.stringify(asgData, null, 2), 'utf8');
        }
      }
    } catch (e) {
      console.warn('Assignments clean up error:', e);
    }

    // Recalculate fleet summary metrics
    const totalCount = data.vehicles.length;
    const onRoadCount = data.vehicles.filter(v => v.status === 'On Road' || v.status === 'Allocated').length;
    const workshopCount = data.vehicles.filter(v => v.status === 'At Workshop').length;
    const readyCount = data.vehicles.filter(v => v.status === 'Ready to Deploy').length;
    const breakdownCount = data.vehicles.filter(v => v.status === 'Breakdown').length;

    if (data.summary?.metrics) {
      data.summary.totalFleet = totalCount;
      if (data.summary.metrics.totalFleet) data.summary.metrics.totalFleet.value = totalCount;
      if (data.summary.metrics.onRoad) data.summary.metrics.onRoad.value = onRoadCount;
      if (data.summary.metrics.atWorkshop) data.summary.metrics.atWorkshop.value = workshopCount;
      if (data.summary.metrics.readyToDeploy) data.summary.metrics.readyToDeploy.value = readyCount;
      if (data.summary.metrics.breakdown) data.summary.metrics.breakdown.value = breakdownCount;
    }

    saveFleetData(data);

    return res.json({
      success: true,
      message: `Vehicle "${regPlate}" successfully deleted.${affectedDriver ? ` Assigned driver "${affectedDriver}" has been unassigned and moved to Standby.` : ''}`,
      deletedRegistration: regPlate,
      unassignedDriver: affectedDriver
    });
  } catch (error) {
    console.error('Vehicle deletion error:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete vehicle.' });
  }
});

export default router;
