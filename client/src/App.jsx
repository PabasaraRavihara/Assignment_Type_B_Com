import React, { useState, useEffect, useRef } from 'react';
import Navbar from './components/Navbar';
import DashboardView from './components/DashboardView';
import CraftsmenView from './components/CraftsmenView';
import LeavesView from './components/LeavesView';
import DesignsView from './components/DesignsView';
import AllocationsView from './components/AllocationsView';
import BenchRadarView from './components/BenchRadarView';
import BenchTimelineView from './components/BenchTimelineView';
import MainOrdersView from './components/MainOrdersView';
import WorkshopBoardView from './components/WorkshopBoardView';
import GoldLedgerView from './components/GoldLedgerView';
import TimeTrackerView from './components/TimeTrackerView';
import ReportHubView from './components/ReportHubView';
import AdminLoginView from './components/AdminLoginView';
import OpeningSplashScreen from './components/OpeningSplashScreen';
import ChangePasswordModal from './components/ChangePasswordModal';
import ShopFloorQRScannerModal from './components/ShopFloorQRScannerModal';
import ApiDocsModal from './components/ApiDocsModal';
import ErrorBoundary from './components/ErrorBoundary';
import { Crown } from 'lucide-react';
import api from './api';
import './App.css'; // Luxury gold styling

const formatApiError = (err) => {
  if (!err) return 'Unknown error occurred.';
  const resErr = err.response?.data?.error;
  if (typeof resErr === 'string') return resErr;
  if (resErr && typeof resErr === 'object') {
    return resErr.message || JSON.stringify(resErr);
  }
  if (typeof err.response?.data?.message === 'string') return err.response.data.message;
  return err.message || 'Operation failed.';
};

const allocKey = (item) => item.id || item.workOrder || String(item._id);

/**
 * Merge server allocations with local state.
 * The SERVER is the source of truth. Local-only items (not on the server) are kept
 * ONLY if they were modified locally in the last 30s (e.g. optimistic update in flight).
 * This stops deleted / cleared orders from being "resurrected" from stale local state or cache.
 * Recently edited items (last 10s) keep their local values over the server copy.
 */
const mergeAllocations = (prev, fetched, recentRef, clearedAt) => {
  const now = Date.now();
  const map = new Map();
  (fetched || []).forEach(item => {
    const key = allocKey(item);
    if (key) map.set(key, item);
  });

  const justCleared = now - clearedAt < 15000;

  (prev || []).forEach(localItem => {
    const key = allocKey(localItem);
    if (!key) return;
    const recent =
      recentRef.current[localItem.id] ||
      (localItem.workOrder && recentRef.current[localItem.workOrder]) ||
      (localItem._id && recentRef.current[String(localItem._id)]);

    const serverItem = map.get(key);
    if (!serverItem) {
      // Keep local-only item only if it was touched very recently and we did not just clear everything
      if (!justCleared && recent && now - recent.timestamp < 30000) {
        map.set(key, localItem);
      }
    } else if (recent && now - recent.timestamp < 10000) {
      map.set(key, { ...serverItem, ...recent.data });
    }
  });

  return Array.from(map.values());
};

export default function App() {
  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('ashadi_theme');
      if (saved) return saved;
    } catch (e) {}
    return 'obsidian';
  });

  useEffect(() => {
    try {
      document.documentElement.setAttribute('data-theme', theme);
      localStorage.setItem('ashadi_theme', theme);
    } catch (e) {}
  }, [theme]);

  const [activeTab, setActiveTab] = useState(() => {
    try {
      const search = window.location.search || '';
      if (search.includes('wo=')) {
        return 'allocations';
      }
    } catch (e) {}
    return 'dashboard';
  });
  const [timelineFocus, setTimelineFocus] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [craftsmen, setCraftsmen] = useState(() => {
    try {
      const saved = localStorage.getItem('ashadi_cached_craftsmen');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [leaves, setLeaves] = useState(() => {
    try {
      const saved = localStorage.getItem('ashadi_cached_leaves');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [designs, setDesigns] = useState(() => {
    try {
      const saved = localStorage.getItem('ashadi_cached_designs');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return [];
  });
  // Gold returned to workshop / transferred between craftsmen (shown in the Gold Ledger)
  const [goldTransactions, setGoldTransactions] = useState([]);
  const [allocations, setAllocations] = useState(() => {
    try {
      const saved = localStorage.getItem('ashadi_cached_allocations');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [timeLogs, setTimeLogs] = useState([]);
  const [clientShops, setClientShops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showFloorKioskModal, setShowFloorKioskModal] = useState(() => {
    try {
      const search = window.location.search || '';
      return search.includes('kiosk');
    } catch (e) {
      return false;
    }
  });

  // Local Date String (YYYY-MM-DD in user's timezone)
  const getLocalDateStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  // JWT Authentication States (Enforces Daily Morning Shift Re-authentication)
  const [authToken, setAuthToken] = useState(() => {
    try {
      const loginDate = localStorage.getItem('ashadi_login_date');
      const todayStr = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`;
      if (!loginDate || loginDate !== todayStr) return null;
      return localStorage.getItem('ashadi_jwt_token') || null;
    } catch (e) {
      return null;
    }
  });

  const [adminUser, setAdminUser] = useState(() => {
    try {
      const loginDate = localStorage.getItem('ashadi_login_date');
      const todayStr = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`;
      if (!loginDate || loginDate !== todayStr) return null;
      const stored = localStorage.getItem('ashadi_admin_user');
      return stored ? JSON.parse(stored) : null;
    } catch (e) {
      return null;
    }
  });

  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [showSplash, setShowSplash] = useState(true);
  const [splashUser, setSplashUser] = useState(null);
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [showApiDocsModal, setShowApiDocsModal] = useState(() => {
    try {
      const search = window.location.search || '';
      return search.includes('api=true') || search.includes('dev=true');
    } catch (e) {
      return false;
    }
  });

  // Global Real-Time Floor QR Scan Toast Notification (Appears on all tabs)
  const [globalScanNotification, setGlobalScanNotification] = useState(null);
  const [targetFloorDate, setTargetFloorDate] = useState(null);
  const globalToastTimerRef = useRef(null);
  const recentLocalUpdatesRef = useRef({});
  // Timestamp of the last successful "Clear All Orders" - prevents stale local data being resurrected
  const clearedAtRef = useRef(0);

  const triggerGlobalScanNotification = (notif) => {
    if (!notif) return;
    setGlobalScanNotification(notif);

    // Crisp & Loud audio chime
    try {
      const audio = new Audio('/sounds/chime.wav');
      audio.volume = 0.85;
      const p = audio.play();
      if (p !== undefined) {
        p.catch(() => {
          try {
            const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(notif.actionColor === '#f59e0b' ? 784.0 : 1046.5, audioCtx.currentTime);
            gain.gain.setValueAtTime(0.30, audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.35);
            osc.start();
            osc.stop(audioCtx.currentTime + 0.35);
          } catch (e2) {}
        });
      }
    } catch (e) {}

    if (globalToastTimerRef.current) clearTimeout(globalToastTimerRef.current);
    globalToastTimerRef.current = setTimeout(() => {
      setGlobalScanNotification(null);
    }, 4200);
  };

  useEffect(() => {
    const handleGlobalFloorScan = (e) => {
      if (e.detail) {
        triggerGlobalScanNotification(e.detail);
      }
    };
    window.addEventListener('ashadi:floor_scan_event', handleGlobalFloorScan);
    return () => {
      window.removeEventListener('ashadi:floor_scan_event', handleGlobalFloorScan);
      if (globalToastTimerRef.current) clearTimeout(globalToastTimerRef.current);
    };
  }, []);

  // Fetch all data
  const loadData = async (targetDate) => {
    try {
      const activeDate = targetDate || sessionStorage.getItem('ashadi_selected_date') || getLocalDateStr();
      const results = await Promise.allSettled([
        api.get(`/dashboard/metrics?date=${activeDate}`),
        api.get('/craftsmen'),
        api.get('/leaves'),
        api.get('/designs'),
        api.get('/allocations'),
        api.get('/timelogs'),
        api.get('/client-shops'),
        api.get('/gold/transactions')
      ]);

      const [metricsRes, craftsRes, leavesRes, designsRes, allocRes, logsRes, shopsRes, goldTxRes] = results;

      if (goldTxRes && goldTxRes.status === 'fulfilled' && goldTxRes.value?.data) {
        setGoldTransactions(goldTxRes.value.data.transactions || []);
      }

      if (metricsRes.status === 'fulfilled' && metricsRes.value?.data) {
        setMetrics(metricsRes.value.data);
      }
      if (craftsRes.status === 'fulfilled' && craftsRes.value?.data) {
        const fetchedCraftsmen = craftsRes.value.data.craftsmen || [];
        setCraftsmen(fetchedCraftsmen);
        try {
          localStorage.setItem('ashadi_cached_craftsmen', JSON.stringify(fetchedCraftsmen));
        } catch (e) {}
      }
      if (leavesRes.status === 'fulfilled' && leavesRes.value?.data) {
        const fetchedLeaves = leavesRes.value.data.leaves || [];
        setLeaves(fetchedLeaves);
        try {
          localStorage.setItem('ashadi_cached_leaves', JSON.stringify(fetchedLeaves));
        } catch (e) {}
      }
      if (designsRes.status === 'fulfilled' && designsRes.value?.data) {
        const fetchedDesigns = designsRes.value.data.designs || [];
        setDesigns(prevDesigns => {
          const map = new Map();
          (prevDesigns || []).forEach(d => {
            if (d.code) map.set(d.code.toUpperCase(), d);
          });
          fetchedDesigns.forEach(s => {
            const code = (s.code || '').toUpperCase();
            if (!code) return;
            const existing = map.get(code);
            // Retain custom imageUrl if server returned empty string
            const finalImg = (s.imageUrl && s.imageUrl.trim() !== '')
              ? s.imageUrl
              : (existing?.imageUrl || '');

            const effectiveLoss = (s.allowableLossPct !== undefined && s.allowableLossPct !== null && s.allowableLossPct !== '')
              ? parseFloat(s.allowableLossPct)
              : ((s.allowableGoldLossPct !== undefined && s.allowableGoldLossPct !== null && s.allowableGoldLossPct !== '')
                  ? parseFloat(s.allowableGoldLossPct)
                  : (existing?.allowableLossPct ?? existing?.allowableGoldLossPct ?? 3.0));

            map.set(code, {
              ...(existing || {}),
              ...s,
              allowableLossPct: effectiveLoss,
              allowableGoldLossPct: effectiveLoss,
              imageUrl: finalImg
            });
          });
          const merged = Array.from(map.values());
          try {
            localStorage.setItem('ashadi_cached_designs', JSON.stringify(merged));
          } catch (e) {}
          return merged;
        });
      }
      if (allocRes.status === 'fulfilled' && allocRes.value?.data) {
        const fetched = allocRes.value.data.allocations || [];
        setAllocations(prev => {
          const merged = mergeAllocations(prev, fetched, recentLocalUpdatesRef, clearedAtRef.current);
          try {
            localStorage.setItem('ashadi_cached_allocations', JSON.stringify(merged));
          } catch (e) {}
          return merged;
        });
      }
      if (logsRes.status === 'fulfilled' && logsRes.value?.data) {
        setTimeLogs(logsRes.value.data.timeLogs || []);
      }
      if (shopsRes.status === 'fulfilled' && shopsRes.value?.data) {
        setClientShops(shopsRes.value.data.shops || []);
      }
    } catch (err) {
      console.error('API load notice:', err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    try {
      localStorage.removeItem('ashadi_jwt_token');
      localStorage.removeItem('ashadi_admin_user');
      localStorage.removeItem('ashadi_login_date');
    } catch (e) {}
    setAuthToken(null);
    setAdminUser(null);
    setSplashUser(null);
    setShowSplash(false);
  };

  const handleLoginSuccess = (user, token) => {
    try {
      localStorage.setItem('ashadi_login_date', getLocalDateStr());
    } catch (e) {}
    setAuthToken(token);
    setAdminUser(user);
    setSplashUser(user);
    setLoading(true);
    setShowSplash(true);
    loadData();
  };

  useEffect(() => {
    const verifyExistingAuth = async () => {
      const token = localStorage.getItem('ashadi_jwt_token');
      const loginDate = localStorage.getItem('ashadi_login_date');
      const todayStr = getLocalDateStr();

      // Daily Morning Shift Lock:
      // If the session was created on a previous day (or no loginDate recorded),
      // require the user to log in afresh with password for today's morning shift!
      if (!token || !loginDate || loginDate !== todayStr) {
        if (token) {
          handleLogout();
        }
        setIsAuthChecking(false);
        setLoading(false);
        return;
      }

      const storedUser = localStorage.getItem('ashadi_admin_user');
      if (storedUser) {
        try {
          setAdminUser(JSON.parse(storedUser));
          loadData();
        } catch (e) {}
      }

      try {
        const res = await api.get('/auth/me');
        if (res.data) {
          setAdminUser(res.data);
          if (!storedUser) loadData();
        }
      } catch (err) {
        if (err.response && err.response.status === 401) {
          handleLogout();
        }
      } finally {
        setIsAuthChecking(false);
      }
    };

    verifyExistingAuth();

    const onAuthExpired = () => {
      handleLogout();
    };
    window.addEventListener('ashadi:auth_expired', onAuthExpired);
    return () => window.removeEventListener('ashadi:auth_expired', onAuthExpired);
  }, []);

  // Auto-detect day rollover (e.g. when laptop is opened the next morning or past midnight)
  useEffect(() => {
    const checkDayRollover = () => {
      const savedDate = localStorage.getItem('ashadi_login_date');
      const todayStr = getLocalDateStr();
      if (savedDate && savedDate !== todayStr && authToken) {
        handleLogout();
      }
    };

    window.addEventListener('focus', checkDayRollover);
    const interval = setInterval(checkDayRollover, 60000); // Check once a minute
    return () => {
      window.removeEventListener('focus', checkDayRollover);
      clearInterval(interval);
    };
  }, [authToken]);

  // Workshop Supervisors can open the Report tab (Daily + Gold Issue reports).
  // The owner-only Monthly Executive Audit is hidden inside ReportHubView and blocked on the server (403).

  // Real-time Piecework Sync: Refresh timelogs whenever switching to the Piecework / Time Tracker tab
  useEffect(() => {
    if (activeTab === 'tracker') {
      api.get('/timelogs').then(tRes => {
        if (tRes.data?.timeLogs) setTimeLogs(tRes.data.timeLogs);
      }).catch(() => {});
    }
  }, [activeTab]);

  // Multi-Device Cloud Auto-Sync (Real-time synchronization between Phone Kiosk & Laptop Floor Monitor)
  useEffect(() => {
    let isSubscribed = true;

    const silentSync = async () => {
      // Skip background polling if tab is minimized or user switched applications
      if (typeof document !== 'undefined' && document.hidden) return;

      try {
        const res = await api.get('/allocations');
        if (!isSubscribed) return;
        if (res.data?.allocations && Array.isArray(res.data.allocations)) {
          setAllocations(prev => {
            const newAllocs = mergeAllocations(prev, res.data.allocations, recentLocalUpdatesRef, clearedAtRef.current);
            try {
              localStorage.setItem('ashadi_cached_allocations', JSON.stringify(newAllocs));
            } catch (e) {}

            // Detect if any specific craftsman had their status changed remotely from another phone or kiosk
            if (prev && prev.length > 0) {
              newAllocs.forEach(na => {
                const pa = prev.find(p => (p.id && p.id === na.id) || (p.workOrder && p.workOrder === na.workOrder));
                if (pa && pa.status !== na.status) {
                  let actionTitle = na.status;
                  let actionIcon = '⚡';
                  let actionColor = '#38bdf8';
                  if (na.status && na.status.includes('Paused')) {
                    actionTitle = na.status;
                    actionIcon = '☕';
                    actionColor = '#f59e0b';
                  } else if (na.status === 'In Progress' && pa.status && pa.status.includes('Paused')) {
                    actionTitle = 'Resumed Bench Work';
                    actionIcon = '▶';
                    actionColor = '#4ade80';
                  } else if (na.status === 'Completed') {
                    actionTitle = 'Completed & Vault Return';
                    actionIcon = '✅';
                    actionColor = '#10b981';
                  } else if (na.status === 'In Progress' && (!pa.dispatchTime || pa.status === 'Standby')) {
                    actionTitle = 'Started Morning Shift';
                    actionIcon = '▶';
                    actionColor = '#4ade80';
                  }

                  const now = new Date();
                  const timeStr = `${String(now.getHours() % 12 || 12).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} ${now.getHours() >= 12 ? 'PM' : 'AM'}`;

                  window.dispatchEvent(new CustomEvent('ashadi:floor_scan_event', {
                    detail: {
                      craftsmanName: na.craftsmanName,
                      craftsmanId: na.craftsmanId,
                      skillTier: na.skillTier,
                      workOrder: na.workOrder,
                      designName: na.designName || na.designCode,
                      actionTitle,
                      actionIcon,
                      actionColor,
                      timeStr,
                      allocationId: na.id || na._id,
                      source: 'PHONE_CLOUD'
                    }
                  }));
                }
              });
            }

            // Detect if any order's status, hours, or times changed remotely on another device
            const hasChanged = newAllocs.length !== prev.length || newAllocs.some(na => {
              const pa = prev.find(p => (p.id && p.id === na.id) || (p.workOrder && p.workOrder === na.workOrder));
              return !pa ||
                     pa.status !== na.status ||
                     pa.actualHours !== na.actualHours ||
                     pa.dispatchTime !== na.dispatchTime ||
                     pa.qtyAllocated !== na.qtyAllocated ||
                     pa.goldReturnedGrams !== na.goldReturnedGrams;
            });
            return hasChanged ? newAllocs : prev;
          });
        }
      } catch (err) {
        // Silently ignore transient network drops
      }
    };

    // Fast 3.5s cloud polling interval for seamless multi-device floor updates
    const syncTimer = setInterval(silentSync, 3500);

    // Instantly sync the moment user switches back to the browser tab
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        silentSync();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      isSubscribed = false;
      clearInterval(syncTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const handleAddCraftsman = async (newCraftsmanData) => {
    try {
      const res = await api.post('/craftsmen', newCraftsmanData);
      setCraftsmen(prev => {
        const updated = [res.data, ...prev];
        try {
          localStorage.setItem('ashadi_cached_craftsmen', JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });
      loadData();
      return { success: true, data: res.data };
    } catch (err) {
      console.error('Failed to add craftsman', err);
      const errMsg = err.response?.data?.error || err.message || 'Failed to add craftsman';
      alert('Error adding craftsman: ' + errMsg);
      return { success: false, error: errMsg };
    }
  };

  const handleUpdateCraftsman = async (craftsmanId, updatedData) => {
    try {
      const res = await api.put(`/craftsmen/${craftsmanId}`, updatedData);
      setCraftsmen(prev => {
        const updated = prev.map(c => c.id === craftsmanId ? res.data : c);
        try {
          localStorage.setItem('ashadi_cached_craftsmen', JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });
      loadData();
      return { success: true, data: res.data };
    } catch (err) {
      console.error('Failed to update craftsman', err);
      const errMsg = err.response?.data?.error || err.message || 'Failed to update craftsman';
      alert('Error updating craftsman: ' + errMsg);
      return { success: false, error: errMsg };
    }
  };

  const handleDeleteCraftsman = async (craftsmanId) => {
    try {
      await api.delete(`/craftsmen/${craftsmanId}`);
      setCraftsmen(prev => {
        const updated = prev.filter(c => c.id !== craftsmanId);
        try {
          localStorage.setItem('ashadi_cached_craftsmen', JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });
      loadData();
    } catch (err) {
      console.error('Failed to delete craftsman', err);
    }
  };

  const handleAddLeave = async (newLeaveData) => {
    try {
      const res = await api.post('/leaves', newLeaveData);
      setLeaves(prev => {
        const updated = [res.data, ...(prev || []).filter(l => l.id !== res.data.id)];
        try {
          localStorage.setItem('ashadi_cached_leaves', JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });
      loadData();
    } catch (err) {
      console.error('Failed to add leave', err);
    }
  };

  const handleDeleteLeave = async (leaveId) => {
    try {
      setLeaves(prev => {
        const updated = (prev || []).filter(l => l.id !== leaveId && String(l._id) !== String(leaveId));
        try {
          localStorage.setItem('ashadi_cached_leaves', JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });
      await api.delete(`/leaves/${leaveId}`);
      await loadData();
    } catch (err) {
      console.error('Failed to delete leave', err);
      alert('Failed to cancel leave record: ' + (err.response?.data?.error || err.message));
      await loadData();
    }
  };

  const handleAddDesign = async (newDesignData) => {
    try {
      const res = await api.post('/designs', newDesignData);
      setDesigns(prev => {
        const updated = [res.data, ...prev.filter(d => (d.code || '').toUpperCase() !== (res.data.code || '').toUpperCase())];
        try {
          localStorage.setItem('ashadi_cached_designs', JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });
      return { success: true, design: res.data };
    } catch (err) {
      console.error('Failed to add design', err);
      return { success: false, error: err.response?.data?.error || err.message };
    }
  };

  const handleUpdateDesign = async (code, updatedData) => {
    const normalizedCode = (code || '').toUpperCase();
    try {
      const parsedLoss = (updatedData.allowableLossPct !== undefined && updatedData.allowableLossPct !== null && updatedData.allowableLossPct !== '')
        ? parseFloat(updatedData.allowableLossPct)
        : (updatedData.allowableGoldLossPct !== undefined && updatedData.allowableGoldLossPct !== null && updatedData.allowableGoldLossPct !== '' ? parseFloat(updatedData.allowableGoldLossPct) : undefined);

      const normalizedData = {
        ...updatedData,
        ...(parsedLoss !== undefined ? { allowableLossPct: parsedLoss, allowableGoldLossPct: parsedLoss } : {})
      };

      // 1. Optimistically update local state & cache immediately so changes are instant and never revert
      setDesigns(prev => {
        const updated = prev.map(d => {
          if (d.code && d.code.toUpperCase() === normalizedCode) {
            return { ...d, ...normalizedData };
          }
          return d;
        });
        try {
          localStorage.setItem('ashadi_cached_designs', JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });

      // 2. Persist to API
      let res;
      try {
        res = await api.put(`/designs/${encodeURIComponent(code)}`, normalizedData);
      } catch (putErr) {
        res = await api.post('/designs', { ...normalizedData, code });
      }

      if (res && res.data) {
        setDesigns(prev => {
          const synced = prev.map(d => (d.code && d.code.toUpperCase() === normalizedCode) ? { ...d, ...res.data } : d);
          try {
            localStorage.setItem('ashadi_cached_designs', JSON.stringify(synced));
          } catch (e) {}
          return synced;
        });
        return { success: true, design: res.data };
      }
      return { success: false, error: 'Empty response from server' };
    } catch (err) {
      console.error('Failed to update design', err);
      return { success: false, error: err.response?.data?.error || err.message };
    }
  };

  const handleAddAllocation = async (newAllocData) => {
    if (!newAllocData) {
      loadData();
      return;
    }
    try {
      const res = await api.post('/allocations', newAllocData);
      if (res.data) {
        setAllocations(prev => [res.data, ...prev]);
      }
      setTimeout(() => {
        loadData();
      }, 350);
      return res.data;
    } catch (err) {
      console.error('Failed to add allocation', err);
      alert('Notice: Could not dispatch order: ' + formatApiError(err));
    }
  };

  // Smart Insert: save manual queue positions for one craftsman's orders in one call
  const handleReorderQueue = async (ranks) => {
    if (!Array.isArray(ranks) || ranks.length === 0) return;
    try {
      await api.put('/allocations/queue-order', { ranks });
      const rankById = new Map(ranks.map(r => [String(r.id), r.queueRank]));
      setAllocations(prev => {
        const updated = prev.map(a => (rankById.has(String(a.id)) ? { ...a, queueRank: rankById.get(String(a.id)) } : a));
        try { localStorage.setItem('ashadi_cached_allocations', JSON.stringify(updated)); } catch (e) {}
        return updated;
      });
    } catch (err) {
      console.error('Failed to save queue order', err);
      alert('Notice: Could not save queue order: ' + formatApiError(err));
    }
  };

  const handleUpdateAllocation = async (allocId, updatedData) => {
    // Record local update with freeze against stale polling overwrites
    const now = Date.now();
    recentLocalUpdatesRef.current[allocId] = { data: updatedData, timestamp: now };
    if (updatedData?.workOrder) {
      recentLocalUpdatesRef.current[updatedData.workOrder] = { data: updatedData, timestamp: now };
    }

    // Optimistic UI update so table and floor monitor update immediately
    setAllocations(prev => {
      const updated = prev.map(a => {
        if (a.id === allocId || a._id === allocId || String(a._id) === allocId || (updatedData?.workOrder && a.workOrder === updatedData.workOrder)) {
          return { ...a, ...updatedData };
        }
        return a;
      });
      try {
        localStorage.setItem('ashadi_cached_allocations', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    try {
      const res = await api.put(`/allocations/${allocId}`, updatedData);
      if (res.data) {
        const { syncedTimeLog, ...allocationData } = res.data;
        setAllocations(prev => {
          const updated = prev.map(a => {
            if (a.id === allocId || a._id === allocId || String(a._id) === allocId || (updatedData?.workOrder && a.workOrder === updatedData.workOrder)) {
              return { ...a, ...allocationData };
            }
            return a;
          });
          try {
            localStorage.setItem('ashadi_cached_allocations', JSON.stringify(updated));
          } catch (e) {}
          return updated;
        });

        // Auto-Bridge: If this allocation was completed, auto-sync into Piecework Time Tracker
        if (syncedTimeLog) {
          setTimeLogs(prev => {
            const existingIdx = prev.findIndex(t =>
              (syncedTimeLog.allocId && t.allocId === syncedTimeLog.allocId) ||
              (!syncedTimeLog.allocId && t.id === syncedTimeLog.id)
            );
            if (existingIdx !== -1) {
              const copy = [...prev];
              copy[existingIdx] = syncedTimeLog;
              return copy;
            }
            return [syncedTimeLog, ...prev];
          });
        } else if (updatedData?.status === 'Completed') {
          api.get('/timelogs').then(tRes => {
            if (tRes.data?.timeLogs) setTimeLogs(tRes.data.timeLogs);
          }).catch(() => {});
        }
      }
    } catch (err) {
      console.warn('Update allocation network notice:', err.message);
      // If server returned a business validation error (e.g. 400), inform the user
      if (err.response && err.response.status >= 400 && err.response.status < 500) {
        alert('Notice: Could not update order: ' + formatApiError(err));
        loadData();
      }
      // For transient network hiccups, preserve the optimistic update in UI without popping modal alert
    }
  };

  // Return unreturned gold to the workshop, or transfer it to another craftsman
  const handleAddGoldTx = async (payload) => {
    try {
      const res = await api.post('/gold/transactions', payload);
      if (res.data) setGoldTransactions(prev => [...prev, res.data]);
      return { ok: true, tx: res.data };
    } catch (err) {
      return { ok: false, error: err?.response?.data?.error || err.message || 'Could not save gold entry.' };
    }
  };

  const handleDeleteGoldTx = async (txId) => {
    try {
      await api.delete(`/gold/transactions/${encodeURIComponent(txId)}`);
      setGoldTransactions(prev => prev.filter(t => t.id !== txId));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.response?.data?.error || err.message || 'Could not delete gold entry.' };
    }
  };

  const handleDeleteAllocation = async (allocId) => {
    try {
      await api.delete(`/allocations/${allocId}`);
      delete recentLocalUpdatesRef.current[allocId];
      setAllocations(prev => {
        const remaining = prev.filter(a => a.id !== allocId && a._id !== allocId && String(a._id) !== allocId);
        try {
          localStorage.setItem('ashadi_cached_allocations', JSON.stringify(remaining));
        } catch (e) {}
        return remaining;
      });
      loadData();
    } catch (err) {
      console.error('Failed to delete allocation', err);
      alert('Failed to delete order: ' + formatApiError(err));
    }
  };

  const handleClearAllAllocations = async () => {
    try {
      const res = await api.post('/allocations/clear-all');

      // Block any stale local data from being merged back in for the next 15s
      clearedAtRef.current = Date.now();
      recentLocalUpdatesRef.current = {};
      try {
        localStorage.removeItem('ashadi_cached_allocations');
      } catch (e) {}

      setAllocations([]);
      await loadData();

      const count = res?.data?.deletedCount ?? res?.data?.deleted ?? '';
      alert(`All sample orders cleared successfully${count !== '' ? ` (${count} removed)` : ''}.`);
    } catch (err) {
      console.error('Failed to clear allocations', err);
      alert('Clear Sample Orders failed: ' + formatApiError(err) +
        (err.response?.status ? ` (HTTP ${err.response.status})` : '') +
        '\n\nCheck that POST /api/allocations/clear-all exists on the server.');
      await loadData();
    }
  };

  const handleAddTimeLog = async (newLogData) => {
    try {
      const res = await api.post('/timelogs', newLogData);
      setTimeLogs(prev => [res.data, ...prev]);
      loadData();
    } catch (err) {
      console.error('Failed to record time log', err);
    }
  };

  const handleDeleteTimeLog = async (id) => {
    try {
      await api.delete(`/timelogs/${encodeURIComponent(id)}`);
      setTimeLogs(prev => prev.filter(t => t.id !== id));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.response?.data?.error || err.message || 'Could not delete piecework log.' };
    }
  };

  const handleUpdateTimeLog = async (id, updatedData) => {
    try {
      const res = await api.put(`/timelogs/${id}`, updatedData);
      setTimeLogs(prev => prev.map(t => t.id === id ? res.data : t));
      return res.data;
    } catch (err) {
      console.error('Failed to update time log', err);
      // Optimistic local fallback
      setTimeLogs(prev => prev.map(t => {
        if (t.id === id) {
          const newBonus = parseFloat(updatedData.bonus !== undefined ? updatedData.bonus : t.bonus);
          return {
            ...t,
            bonus: newBonus,
            totalPay: parseFloat(((t.basePay || 0) + newBonus).toFixed(2))
          };
        }
        return t;
      }));
    }
  };

  const handleAddClientShop = async (newShopData) => {
    try {
      const res = await api.post('/client-shops', newShopData);
      setClientShops(prev => [...prev, res.data]);
      loadData();
      return res.data;
    } catch (err) {
      console.error('Failed to add client shop', err);
      throw err;
    }
  };

  const handleUpdateClientShop = async (shopId, updatedData) => {
    try {
      const res = await api.put(`/client-shops/${shopId}`, updatedData);
      setClientShops(prev => prev.map(s => s.id === shopId ? res.data : s));
      loadData();
    } catch (err) {
      console.error('Failed to update client shop', err);
    }
  };

  const handleDeleteClientShop = async (shopId) => {
    try {
      await api.delete(`/client-shops/${shopId}`);
      setClientShops(prev => prev.filter(s => s.id !== shopId));
      loadData();
    } catch (err) {
      console.error('Failed to delete client shop', err);
    }
  };

  const today = new Date().toISOString().split('T')[0];
  const todayLeavesCount = (leaves || []).filter(l => l.date === today).length;

  // Luxury Brand Opening Splash Screen (Shown during initial boot and after login)
  if (showSplash) {
    return (
      <OpeningSplashScreen
        isLoading={isAuthChecking || (!!authToken && loading)}
        user={splashUser || adminUser}
        minDuration={1900}
        onComplete={() => setShowSplash(false)}
      />
    );
  }

  // If not authenticated via JWT, present the Luxury Admin Login Screen
  if (!authToken || !adminUser) {
    return <AdminLoginView onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <div className="app-shell">
      <Navbar
        activeTab={activeTab}
        setActiveTab={(tab) => {
          if (tab === 'allocations' || tab === 'floor') {
            try {
              const savedDate = sessionStorage.getItem('ashadi_selected_date');
              if (savedDate) setTargetFloorDate(savedDate);
            } catch (e) {}
          }
          setActiveTab(tab);
        }}
        craftsmenCount={craftsmen.length || 63}
        todayAbsentCount={todayLeavesCount}
        adminUser={adminUser}
        currentTheme={theme}
        onThemeChange={setTheme}
        onOpenKiosk={() => setShowFloorKioskModal(true)}
        onOpenApiDocs={() => setShowApiDocsModal(true)}
        onOpenChangePassword={() => setShowChangePasswordModal(true)}
        onLogout={handleLogout}
      />

      <ErrorBoundary onReset={() => setActiveTab('dashboard')}>
        <main className="page-container">
          {activeTab === 'dashboard' && (
            <DashboardView
              metrics={metrics}
              loading={loading}
              craftsmen={craftsmen}
              designs={designs}
              timeLogs={timeLogs}
              leaves={leaves}
              allocations={allocations}
              clientShops={clientShops}
              onOpenKiosk={() => setShowFloorKioskModal(true)}
              onMetricsUpdate={setMetrics}
              onReloadData={loadData}
              onDateChange={(d) => setTargetFloorDate(d)}
              onNavigateTab={(tab, opts) => {
                const dateToSet = opts?.date || (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('ashadi_selected_date') : null);
                if (dateToSet) setTargetFloorDate(dateToSet);
                if (tab === 'benchtimeline') {
                  setTimelineFocus({ filter: opts?.filter || 'all', craftsmanId: opts?.craftsmanId || null, nonce: Date.now() });
                }
                setActiveTab(tab);
              }}
            />
          )}

          {activeTab === 'craftsmen' && (
            <CraftsmenView
              craftsmen={craftsmen}
              allocations={allocations}
              designs={designs}
              onAddCraftsman={handleAddCraftsman}
              onUpdateCraftsman={handleUpdateCraftsman}
              onDeleteCraftsman={handleDeleteCraftsman}
            />
          )}

          {activeTab === 'leaves' && (
            <LeavesView
              leaves={leaves}
              craftsmen={craftsmen}
              onAddLeave={handleAddLeave}
              onDeleteLeave={handleDeleteLeave}
              metrics={metrics}
            />
          )}

          {activeTab === 'designs' && (
            <DesignsView
              designs={designs}
              onAddDesign={handleAddDesign}
              onUpdateDesign={handleUpdateDesign}
            />
          )}

          {(activeTab === 'allocations' || activeTab === 'floor') && (
            <AllocationsView
              allocations={allocations}
              craftsmen={craftsmen}
              designs={designs}
              leaves={leaves}
              clientShops={clientShops}
              targetDate={targetFloorDate}
              onAddAllocation={handleAddAllocation}
              onReorderQueue={handleReorderQueue}
              onUpdateAllocation={handleUpdateAllocation}
              onDeleteAllocation={handleDeleteAllocation}
              onClearAllAllocations={handleClearAllAllocations}
              onAddClientShop={handleAddClientShop}
              onUpdateClientShop={handleUpdateClientShop}
              onDeleteClientShop={handleDeleteClientShop}
              goldTransactions={goldTransactions}
            />
          )}
          {activeTab === 'goldledger' && (
            <GoldLedgerView
              allocations={allocations}
              craftsmen={craftsmen}
              goldTransactions={goldTransactions}
              onAddGoldTx={handleAddGoldTx}
              onDeleteGoldTx={handleDeleteGoldTx}
            />
          )}
          {activeTab === 'benchtimeline' && (
            <BenchTimelineView
              allocations={allocations}
              craftsmen={craftsmen}
              onUpdateAllocation={handleUpdateAllocation}
              focus={timelineFocus}
            />
          )}
          {activeTab === 'radar' && (
            <BenchRadarView
              allocations={allocations}
              craftsmen={craftsmen}
              onReorderQueue={handleReorderQueue}
              onUpdateAllocation={handleUpdateAllocation}
            />
          )}
                    {activeTab === 'board' && <WorkshopBoardView />}
                    {activeTab === 'mainorders' && <MainOrdersView />}
          {activeTab === 'tracker' && (
            <TimeTrackerView
              timeLogs={timeLogs}
              craftsmen={craftsmen}
              designs={designs}
              onAddTimeLog={handleAddTimeLog}
              onUpdateTimeLog={handleUpdateTimeLog}
              onDeleteTimeLog={handleDeleteTimeLog}
            />
          )}

          {(activeTab === 'monthlyReport' || activeTab === 'report') && (
            <ReportHubView
              allocations={allocations}
              craftsmen={craftsmen}
              designs={designs}
              leaves={leaves}
              selectedDate={today}
              adminUser={adminUser}
              goldTransactions={goldTransactions}
              onNavigateTab={(tab) => setActiveTab(tab)}
            />
          )}

          {/* Discreet Footer with Developer API Trigger & Developer Credit */}
          <footer style={{
            marginTop: '45px',
            padding: '20px 14px 14px 14px',
            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
            fontSize: '11.5px',
            color: '#64748b'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span>Ashadi Jewellers Workshop Production & Labour Costing System • {craftsmen.length || 63} Benches</span>
              <span style={{ color: 'rgba(212, 175, 55, 0.4)' }}>•</span>
              <span style={{
                color: '#cbd5e1',
                fontWeight: '600',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px'
              }}>
                <span className="footer-engineer-pill" style={{
                  background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.3) 0%, rgba(180, 130, 20, 0.2) 100%)',
                  border: '1px solid rgba(212, 175, 55, 0.5)',
                  padding: '2px 7px',
                  borderRadius: '4px',
                  fontSize: '10px',
                  fontWeight: '800',
                  color: 'var(--gold-primary, #fef08a)',
                  letterSpacing: '0.5px'
                }}>PR</span>
                <span>Engineered by <strong className="footer-engineer-name" style={{ color: 'var(--gold-primary, #fef08a)', fontWeight: '700' }}>Pabasara Ravihara</strong></span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowApiDocsModal(true)}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#64748b',
                fontSize: '11px',
                cursor: 'pointer',
                opacity: 0.8,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px'
              }}
              title="Open Enterprise Developer REST API & Postman Specification"
            >
              ⚙️ Developer API & Postman
            </button>
          </footer>
        </main>
      </ErrorBoundary>

      {/* Global Real-Time Shop Floor QR Scan Notification Toast (Visible Across All Tabs) */}
      {globalScanNotification && (
        <div style={{
          position: 'fixed',
          top: '24px',
          right: '24px',
          zIndex: 999999,
          minWidth: '340px',
          maxWidth: '430px',
          background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.98) 0%, rgba(10, 17, 40, 0.98) 100%)',
          border: `1.5px solid ${globalScanNotification.actionColor || '#f59e0b'}`,
          borderRadius: '12px',
          boxShadow: `0 14px 40px rgba(0, 0, 0, 0.8), 0 0 30px ${globalScanNotification.actionColor ? `${globalScanNotification.actionColor}40` : 'rgba(245, 158, 11, 0.3)'}`,
          padding: '14px 18px',
          animation: 'slideInRight 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
          backdropFilter: 'blur(16px)',
          color: '#ffffff',
          overflow: 'hidden'
        }}>
          {/* Top Line: Badge, Timestamp & Dismiss Button */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{
                background: globalScanNotification.actionColor ? `${globalScanNotification.actionColor}20` : 'rgba(245, 158, 11, 0.2)',
                color: globalScanNotification.actionColor || '#fbbf24',
                border: `1px solid ${globalScanNotification.actionColor || '#fbbf24'}`,
                borderRadius: '4px',
                padding: '2px 8px',
                fontSize: '10px',
                fontWeight: '900',
                letterSpacing: '0.6px',
                textTransform: 'uppercase',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px'
              }}>
                <span>{globalScanNotification.actionIcon || '📷'}</span>
                <span>QR SCAN DETECTED</span>
              </span>
              <span style={{ fontSize: '11px', color: '#94a3b8', fontFamily: 'monospace', fontWeight: 'bold' }}>
                {globalScanNotification.timeStr}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setGlobalScanNotification(null)}
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                border: 'none',
                color: '#94a3b8',
                cursor: 'pointer',
                borderRadius: '50%',
                width: '22px',
                height: '22px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '12px',
                lineHeight: 1
              }}
              title="Close notification"
            >
              ✕
            </button>
          </div>

          {/* Craftsman Name & Bench Badge */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
            <div style={{ fontSize: '15px', fontWeight: '900', color: '#f8fafc', letterSpacing: '-0.2px' }}>
              {globalScanNotification.craftsmanName}
            </div>
            <div style={{
              background: 'rgba(212, 175, 55, 0.2)',
              color: '#fef08a',
              border: '1px solid rgba(212, 175, 55, 0.4)',
              borderRadius: '4px',
              padding: '2px 8px',
              fontSize: '11px',
              fontWeight: '900'
            }}>
              Bench {globalScanNotification.craftsmanId}
            </div>
          </div>

          {/* Work Order, Design & Action Pill */}
          <div style={{
            background: 'rgba(0, 0, 0, 0.35)',
            border: '1px solid rgba(255, 255, 255, 0.06)',
            borderRadius: '6px',
            padding: '6px 10px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '8px'
          }}>
            <div style={{ fontSize: '11px', color: '#cbd5e1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <span style={{ color: '#d4af37', fontWeight: 'bold' }}>{globalScanNotification.workOrder}</span>
              {globalScanNotification.designName && <span style={{ color: '#94a3b8' }}> • {globalScanNotification.designName}</span>}
            </div>
            <div style={{
              fontSize: '12px',
              fontWeight: 'bold',
              color: globalScanNotification.actionColor || '#38bdf8',
              whiteSpace: 'nowrap',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px'
            }}>
              <span>{globalScanNotification.actionIcon || '⚡'}</span>
              <span>{globalScanNotification.actionTitle}</span>
            </div>
          </div>

          {/* Quick Action to view bench on Live Floor Monitor */}
          <button
            type="button"
            onClick={() => {
              if (globalScanNotification.date) {
                setTargetFloorDate(globalScanNotification.date);
              }
              setActiveTab('allocations');
              setGlobalScanNotification(null);
              setTimeout(() => {
                window.dispatchEvent(new CustomEvent('ashadi:highlight_bench', {
                  detail: {
                    craftsmanId: globalScanNotification.craftsmanId,
                    date: globalScanNotification.date
                  }
                }));
              }, 150);
            }}
            style={{
              width: '100%',
              padding: '6px 10px',
              background: 'rgba(212, 175, 55, 0.12)',
              border: '1px solid rgba(212, 175, 55, 0.35)',
              borderRadius: '6px',
              color: '#fef08a',
              fontSize: '11px',
              fontWeight: 'bold',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px'
            }}
          >
            <span>🔍 View Bench {globalScanNotification.craftsmanId} in Live Floor Monitor</span>
          </button>

          {/* 4.2s Countdown Shrink Bar */}
          <div style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            height: '3px',
            background: 'rgba(255, 255, 255, 0.1)'
          }}>
            <div style={{
              height: '100%',
              background: globalScanNotification.actionColor || '#f59e0b',
              width: '100%',
              animation: 'shrinkBar 4.2s linear forwards'
            }} />
          </div>
        </div>
      )}

      {/* Admin Change Password Modal */}
      {showChangePasswordModal && (
        <ChangePasswordModal
          isOpen={showChangePasswordModal}
          onClose={() => setShowChangePasswordModal(false)}
        />
      )}

      {/* Global Touchless Shop Floor QR Kiosk Modal */}
      {showFloorKioskModal && (
        <ShopFloorQRScannerModal
          isOpen={showFloorKioskModal}
          onClose={() => setShowFloorKioskModal(false)}
          allocations={allocations}
          onUpdateAllocation={handleUpdateAllocation}
        />
      )}
      {/* Enterprise REST API Integration Specification & Postman Collection Modal */}
      {showApiDocsModal && (
        <ApiDocsModal
          isOpen={showApiDocsModal}
          onClose={() => setShowApiDocsModal(false)}
        />
      )}
    </div>
  );
}
