import React, { createContext, useContext, useState } from 'react';

const STORAGE_KEY = 'sikhar_driver_lang';

export const DRIVER_TRANSLATIONS = {
  en: {
    driverConsole: 'Driver Console',
    mainCockpit: 'MAIN COCKPIT',
    financeBilling: 'FINANCE & BILLING',
    vehicleFleet: 'VEHICLE & FLEET',
    assistance: 'ASSISTANCE',
    overview: 'Dashboard Overview',
    leaves: 'Leave Requests',
    kyc: 'Driver Profile',
    wallet: 'Smart Wallet',
    invoices: 'Rental Invoices',
    vehicle: 'Assigned Leases & Vehicle',
    vehicleShort: 'Assigned Leases',
    shifts: 'Attendance & Shift Logs',
    support: '24/7 Hub Help & SOS',
    syncTelemetry: 'Sync Live Telemetry',
    syncing: 'Syncing...',
    signOut: 'Sign Out Driver Console',
    home: 'Home',
    profile: 'Profile',
    leasesTab: 'Leases',
    invoicesTab: 'Invoices',
    vehicleLabel: 'Vehicle',
    todaysCar: "TODAY'S CAR",
    onDuty: 'On Duty',
    offDuty: 'Off Duty',
    sosHelp: 'SOS Help',
    welcomeBack: 'Welcome back',
    walletBalance: 'Wallet Balance',
    pendingToAdmin: 'Pending to Admin',
    todaysInvoices: "Today's Invoices",
    securityDeposit: 'Security Deposit',
    allCleared: 'All Cleared',
    paymentDue: 'Payment Due',
    unassigned: 'Unassigned',
    viewMaintenanceSos: 'View Maintenance & SOS →',
    ongoingLease: 'Ongoing Lease',
    completedLeases: 'Completed / Past Leases',
    totalAssignedLeases: 'Total Assigned Leases',
    syncLeases: 'Sync Leases',
    assignedLeasesHeading: 'Assigned Leases & Vehicle',
    assignedLeasesSub: 'Your ongoing lease agreement, allocated vehicle, and complete past lease history',
    currentAssignedVehicle: 'Current Assigned Vehicle',
    replacementVehicleAssigned: 'Replacement Vehicle Assigned',
    hubHelpCenter: 'Hub Helpdesk & Emergency Operations Center',
    raiseTicketTitle: 'Raise Vehicle Maintenance or Operations Ticket',
    vehicleNumberLabel: 'Vehicle Number *',
    issueCategoryLabel: 'Issue Category *',
    problemDescLabel: 'Problem Description & Current Location *',
    submitTicketBtn: 'Submit Ticket to Operations Desk',
    sendingTicketBtn: 'Sending to Escalation Master...',
    yourTicketsTitle: 'Your Maintenance & Escalation Tickets',
    applyForLeave: 'Apply for Leave',
    leaveStartDate: 'Start Date',
    leaveEndDate: 'End Date',
    leaveReason: 'Reason',
    totalMoneySpent: 'Total Money Spent',
    totalPayableSikhar: 'Total Payable to Sikhar',
    amountPaid: 'Amount Paid',
    balancePayable: 'Balance Payable to Sikhar',
    payNow: 'Pay Now',
    languageLabel: 'Language'
  },
  hi: {
    driverConsole: 'ड्राइवर कंसोल',
    mainCockpit: 'मुख्य डैशबोर्ड',
    financeBilling: 'वित्तीय और बिलिंग',
    vehicleFleet: 'वाहन और लीज़',
    assistance: 'सहायता केंद्र',
    overview: 'डैशबोर्ड अवलोकन',
    leaves: 'अवकाश अनुरोध',
    kyc: 'ड्राइवर प्रोफ़ाइल',
    wallet: 'स्मार्ट वॉलेट',
    invoices: 'किराया चालान',
    vehicle: 'आवंटित लीज़ एवं वाहन',
    vehicleShort: 'आवंटित लीज़',
    shifts: 'उपस्थिति एवं शिफ्ट लॉग',
    support: '24/7 सहायता एवं SOS',
    syncTelemetry: 'लाइव डेटा सिंक करें',
    syncing: 'सिंक हो रहा है...',
    signOut: 'लॉग आउट करें',
    home: 'होम',
    profile: 'प्रोफ़ाइल',
    leasesTab: 'लीज़',
    invoicesTab: 'चालान',
    vehicleLabel: 'वाहन',
    todaysCar: 'आज का बदला वाहन',
    onDuty: 'ड्यूटी पर',
    offDuty: 'ऑफ़ ड्यूटी',
    sosHelp: 'SOS सहायता',
    welcomeBack: 'वापसी पर स्वागत है',
    walletBalance: 'वॉलेट बैलेंस',
    pendingToAdmin: 'एडमिन को बकाया',
    todaysInvoices: 'आज के चालान',
    securityDeposit: 'सिक्योरिटी डिपॉज़िट',
    allCleared: 'कोई बकाया नहीं',
    paymentDue: 'भुगतान बकाया',
    unassigned: 'आवंटित नहीं',
    viewMaintenanceSos: 'मरम्मत एवं SOS देखें →',
    ongoingLease: 'चालू लीज़',
    completedLeases: 'पूर्ण / पुरानी लीज़',
    totalAssignedLeases: 'कुल आवंटित लीज़',
    syncLeases: 'लीज़ सिंक करें',
    assignedLeasesHeading: 'आवंटित लीज़ एवं वाहन',
    assignedLeasesSub: 'आपकी चालू लीज़, आवंटित वाहन और पुरानी लीज़ का पूरा विवरण',
    currentAssignedVehicle: 'वर्तमान आवंटित वाहन',
    replacementVehicleAssigned: 'बदला हुआ वाहन आवंटित',
    hubHelpCenter: 'हब हेल्पडेस्क एवं आपातकालीन सहायता केंद्र',
    raiseTicketTitle: 'वाहन मरम्मत या सहायता टिकट दर्ज करें',
    vehicleNumberLabel: 'वाहन नंबर *',
    issueCategoryLabel: 'समस्या की श्रेणी *',
    problemDescLabel: 'समस्या का विवरण एवं वर्तमान स्थान *',
    submitTicketBtn: 'सहायता डेस्क को टिकट भेजें',
    sendingTicketBtn: 'एस्केलेशन मास्टर को भेजा जा रहा है...',
    yourTicketsTitle: 'आपके मरम्मत एवं सहायता टिकट',
    applyForLeave: 'छुट्टी के लिए आवेदन करें',
    leaveStartDate: 'शुरू की तारीख',
    leaveEndDate: 'समाप्ति तारीख',
    leaveReason: 'छुट्टी का कारण',
    totalMoneySpent: 'कुल खर्च राशि',
    totalPayableSikhar: 'शिखर को कुल देय राशि',
    amountPaid: 'भुगतान की गई राशि',
    balancePayable: 'शिखर को शेष देय राशि',
    payNow: 'अभी भुगतान करें',
    languageLabel: 'भाषा'
  }
};

const DriverLangContext = createContext({
  lang: 'en',
  setLang: () => {},
  t: (key) => DRIVER_TRANSLATIONS.en[key] || key
});

export function DriverLangProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved === 'hi' ? 'hi' : 'en';
    } catch {
      return 'en';
    }
  });

  const setLang = (nextLang) => {
    const clean = nextLang === 'hi' ? 'hi' : 'en';
    setLangState(clean);
    try {
      localStorage.setItem(STORAGE_KEY, clean);
    } catch {
      // ignore storage quota errors
    }
  };

  const t = (key) => {
    const dict = DRIVER_TRANSLATIONS[lang] || DRIVER_TRANSLATIONS.en;
    return dict[key] || DRIVER_TRANSLATIONS.en[key] || key;
  };

  return (
    <DriverLangContext.Provider value={{ lang, setLang, t }}>
      {children}
    </DriverLangContext.Provider>
  );
}

export function useDriverLang() {
  return useContext(DriverLangContext);
}
