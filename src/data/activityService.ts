import { ActivityLog } from '../types';

export const INITIAL_ACTIVITY_LOGS: ActivityLog[] = [];

export const getActivityLogs = (): ActivityLog[] => {
  try {
    if (typeof window !== 'undefined' && window.localStorage?.getItem('xenon_shared_device') === 'true') {
      return INITIAL_ACTIVITY_LOGS;
    }
    const saved = localStorage.getItem('xenon_dynamic_activity_logs');
    if (saved) {
      return JSON.parse(saved);
    }
  } catch (e) {
    console.warn(e);
  }
  return INITIAL_ACTIVITY_LOGS;
};

export const saveActivityLogs = (logs: ActivityLog[]): void => {
  try {
    if (typeof window !== 'undefined' && window.localStorage?.getItem('xenon_shared_device') === 'true') {
      return;
    }
    localStorage.setItem('xenon_dynamic_activity_logs', JSON.stringify(logs));
  } catch (e) {
    console.warn(e);
  }
};

export const addActivityLog = (
  log: Omit<ActivityLog, 'id' | 'timestamp'>
): ActivityLog => {
  const currentLogs = getActivityLogs();
  const now = new Date();
  const formattedTime = now.toLocaleDateString('en-CA') + ' ' + now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  
  const newLog: ActivityLog = {
    ...log,
    id: `act_${Date.now()}`,
    timestamp: formattedTime
  };

  const updated = [newLog, ...currentLogs];
  saveActivityLogs(updated);
  return newLog;
};
