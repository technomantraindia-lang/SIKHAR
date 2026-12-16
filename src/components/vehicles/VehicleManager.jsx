import React, { useState, useEffect } from 'react';
import VehicleMasterPage from './VehicleMasterPage';
import VehicleDetailPage from './VehicleDetailPage';
import AddVehiclePage from './AddVehiclePage';
import VehicleAssignmentPage from './VehicleAssignmentPage';

export default function VehicleManager({ subRoute = null, initialVehicleId = null, onNavigate, onBackToDashboard }) {
  const getInitialView = () => {
    if (subRoute === 'assignment') return 'assignment';
    if (initialVehicleId) return 'detail';
    try {
      const savedMode = localStorage.getItem('sikhar_vehicle_view_mode');
      const savedId = localStorage.getItem('sikhar_vehicle_selected_id');
      if (savedMode === 'assignment') return 'assignment';
      if (savedMode === 'detail' && savedId) return 'detail';
      if (savedMode === 'add') return 'add';
    } catch {
      // fallback
    }
    return 'master';
  };

  const getInitialId = () => {
    if (initialVehicleId) return initialVehicleId;
    try {
      return localStorage.getItem('sikhar_vehicle_selected_id') || null;
    } catch {
      return null;
    }
  };

  const [viewMode, setViewMode] = useState(getInitialView);
  const [selectedVehicleId, setSelectedVehicleId] = useState(getInitialId);
  const [editingVehicle, setEditingVehicle] = useState(null);
  const [editReturnTarget, setEditReturnTarget] = useState('master');
  const [addInitialCategory, setAddInitialCategory] = useState('');

  // Sync subRoute prop changes from sidebar navigation
  useEffect(() => {
    if (subRoute === 'assignment') {
      setViewMode('assignment');
      try {
        localStorage.setItem('sikhar_vehicle_view_mode', 'assignment');
      } catch {
        // ignore
      }
    } else if (subRoute === 'master' && viewMode === 'assignment') {
      setViewMode('master');
      try {
        localStorage.setItem('sikhar_vehicle_view_mode', 'master');
      } catch {
        // ignore
      }
    }
  }, [subRoute]);

  const handleSelectVehicle = (vehicleId) => {
    setSelectedVehicleId(vehicleId);
    setViewMode('detail');
    try {
      localStorage.setItem('sikhar_vehicle_view_mode', 'detail');
      localStorage.setItem('sikhar_vehicle_selected_id', vehicleId);
    } catch {
      // ignore
    }
  };

  const handleOpenAddVehicle = (initialCat = '') => {
    setEditingVehicle(null);
    setAddInitialCategory(typeof initialCat === 'string' ? initialCat : '');
    setViewMode('add');
    try {
      localStorage.setItem('sikhar_vehicle_view_mode', 'add');
    } catch {
      // ignore
    }
  };

  const handleOpenEditVehicle = (vehicle, returnTo = 'master') => {
    setEditingVehicle(vehicle);
    setEditReturnTarget(returnTo);
    setViewMode('edit');
    try {
      localStorage.setItem('sikhar_vehicle_view_mode', 'edit');
    } catch {
      // ignore
    }
  };

  const handleOpenAssignment = () => {
    setViewMode('assignment');
    if (onNavigate) {
      onNavigate('vehicle-assignments');
    }
    try {
      localStorage.setItem('sikhar_vehicle_view_mode', 'assignment');
    } catch {
      // ignore
    }
  };

  const handleBackToMaster = () => {
    setViewMode('master');
    setEditingVehicle(null);
    setSelectedVehicleId(null);
    if (onNavigate) {
      onNavigate('vehicles');
    }
    try {
      localStorage.setItem('sikhar_vehicle_view_mode', 'master');
      localStorage.removeItem('sikhar_vehicle_selected_id');
    } catch {
      // ignore
    }
  };

  const handleAddSuccess = (newVehicle) => {
    if (newVehicle && newVehicle.id) {
      handleSelectVehicle(newVehicle.id);
    } else {
      handleBackToMaster();
    }
  };

  const handleEditSuccess = (updatedVehicle) => {
    setEditingVehicle(null);
    if (editReturnTarget === 'detail' && updatedVehicle?.id) {
      handleSelectVehicle(updatedVehicle.id);
    } else {
      handleBackToMaster();
    }
  };

  const handleNavigateToDriver = (_driverName) => {
    if (onNavigate) {
      onNavigate('drivers');
    }
  };

  if (viewMode === 'detail' && selectedVehicleId) {
    return (
      <VehicleDetailPage
        vehicleId={selectedVehicleId}
        onBack={handleBackToMaster}
        onNavigateToDriver={handleNavigateToDriver}
        onNavigateToAssignment={handleOpenAssignment}
        onEdit={(v) => handleOpenEditVehicle(v, 'detail')}
      />
    );
  }

  if (viewMode === 'add' || viewMode === 'edit') {
    return (
      <AddVehiclePage
        key={viewMode === 'edit' ? (editingVehicle?.id || 'edit-vehicle') : `new-vehicle-${addInitialCategory}`}
        onBack={handleBackToMaster}
        vehicle={viewMode === 'edit' ? editingVehicle : null}
        initialCategory={viewMode === 'add' ? addInitialCategory : ''}
        onSuccess={viewMode === 'edit' ? handleEditSuccess : handleAddSuccess}
      />
    );
  }

  if (viewMode === 'assignment') {
    return (
      <VehicleAssignmentPage
        onNavigateToAllVehicles={handleBackToMaster}
        onNavigateToAddVehicle={handleOpenAddVehicle}
        onBackToDashboard={onBackToDashboard}
        onNavigate={onNavigate}
      />
    );
  }

  return (
    <VehicleMasterPage
      onSelectVehicle={handleSelectVehicle}
      onOpenAddVehicle={handleOpenAddVehicle}
      onEditVehicle={(v) => handleOpenEditVehicle(v, 'master')}
      onOpenAssignment={handleOpenAssignment}
      onBackToDashboard={onBackToDashboard}
    />
  );
}
