import React, { useState, useEffect } from 'react';
import {
  Lock,
  KeyRound,
  Settings,
  X,
  CheckCircle2,
  AlertCircle,
  ShieldAlert
} from 'lucide-react';
import { Language } from '../types';
import { triggerHaptic } from '../utils/haptics';
import {
  getStoredPrivacyPinHash,
  saveStoredPrivacyPinHash,
  hashPrivacyPin,
  verifyPrivacyPin,
  setMemoryVaultPassphrase,
  isSharedDeviceMode,
  setSharedDeviceMode
} from '../utils/clientVaultCrypto';

interface RecordsPrivacyLockProps {
  language: Language;
  onUnlock: () => void;
  isLocked: boolean;
  onLockToggle: (enabled: boolean) => void;
  showSettingsOnly?: boolean;
  onCloseSettingsOnly?: () => void;
}

export const RecordsPrivacyLock: React.FC<RecordsPrivacyLockProps> = ({
  language,
  onUnlock,
  isLocked,
  onLockToggle,
  showSettingsOnly = false,
  onCloseSettingsOnly
}) => {
  const [pinInput, setPinInput] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [shakeError, setShakeError] = useState<boolean>(false);
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [verifying, setVerifying] = useState<boolean>(false);

  // First-time Vault PIN setup state (no hardcoded default PIN)
  const [storedPinHash, setStoredPinHash] = useState<string | null>(() => getStoredPrivacyPinHash());
  const [setupPin, setSetupPin] = useState('');
  const [setupConfirmPin, setSetupConfirmPin] = useState('');
  const [settingUpPin, setSettingUpPin] = useState(false);

  const [isLockEnabled, setIsLockEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('telemed_privacy_lock_enabled');
    return saved === null ? true : saved === 'true';
  });
  const [sharedDevice, setSharedDevice] = useState<boolean>(() => isSharedDeviceMode());

  // PIN Change form state
  const [currentPinAttempt, setCurrentPinAttempt] = useState('');
  const [newPinAttempt, setNewPinAttempt] = useState('');
  const [confirmPinAttempt, setConfirmPinAttempt] = useState('');
  const [pinChangeStatus, setPinChangeStatus] = useState<{ type: 'idle' | 'success' | 'error'; msg: string }>({
    type: 'idle',
    msg: ''
  });

  useEffect(() => {
    const handleSharedChange = () => {
      setSharedDevice(isSharedDeviceMode());
      setStoredPinHash(getStoredPrivacyPinHash());
    };
    window.addEventListener('xenon-shared-device-changed', handleSharedChange);
    return () => window.removeEventListener('xenon-shared-device-changed', handleSharedChange);
  }, []);

  const isSettingsOpen = showSettingsOnly || showSettingsModal;
  const handleCloseSettings = () => {
    setShowSettingsModal(false);
    if (onCloseSettingsOnly) {
      onCloseSettingsOnly();
    }
  };

  const verifyPin = async (candidatePin: string) => {
    if (!storedPinHash || verifying) return;
    setVerifying(true);
    try {
      const ok = await verifyPrivacyPin(candidatePin, storedPinHash);
      if (ok) {
        triggerHaptic('success');
        setMemoryVaultPassphrase(candidatePin);
        setPinInput('');
        setErrorMessage('');
        onUnlock();
      } else {
        triggerHaptic('error');
        setErrorMessage(
          language === 'np' ? 'गलत गोप्य पिन नम्बर! पुन: प्रयास गर्नुहोस्।' : 'Incorrect Vault PIN. Please try again.'
        );
        setShakeError(true);
        setTimeout(() => {
          setShakeError(false);
          setPinInput('');
        }, 500);
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleDigitPress = (digit: string) => {
    if (!storedPinHash || verifying) return;
    triggerHaptic('light');
    setErrorMessage('');
    if (pinInput.length < 8) {
      setPinInput((prev) => prev + digit);
    }
  };

  const handleBackspace = () => {
    triggerHaptic('light');
    setErrorMessage('');
    setPinInput((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    triggerHaptic('light');
    setErrorMessage('');
    setPinInput('');
  };

  // Keyboard listener for PIN typing when PIN hash exists
  useEffect(() => {
    if (!isLocked || !storedPinHash) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].includes(e.key)) {
        handleDigitPress(e.key);
      } else if (e.key === 'Backspace') {
        handleBackspace();
      } else if (e.key === 'Enter' && pinInput.length >= 4) {
        verifyPin(pinInput);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isLocked, pinInput, storedPinHash, verifying]);

  const handleInitialPinSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    if (!/^\d{4,8}$/.test(setupPin)) {
      triggerHaptic('warning');
      setErrorMessage(
        language === 'np' ? 'भल्ट पिन ४ देखि ८ अंकको हुनुपर्छ।' : 'Vault PIN must be 4 to 8 digits.'
      );
      return;
    }
    if (setupPin !== setupConfirmPin) {
      triggerHaptic('warning');
      setErrorMessage(
        language === 'np' ? 'दुवै पिन मेल खाएन।' : 'PIN confirmation does not match.'
      );
      return;
    }
    setSettingUpPin(true);
    try {
      const hash = await hashPrivacyPin(setupPin);
      saveStoredPrivacyPinHash(hash);
      setStoredPinHash(hash);
      setMemoryVaultPassphrase(setupPin);
      setSetupPin('');
      setSetupConfirmPin('');
      triggerHaptic('success');
      onUnlock();
    } catch {
      setErrorMessage('WebCrypto unavailable in this browser.');
    } finally {
      setSettingUpPin(false);
    }
  };

  const handleSavePinChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinChangeStatus({ type: 'idle', msg: '' });

    if (storedPinHash) {
      const ok = await verifyPrivacyPin(currentPinAttempt, storedPinHash);
      if (!ok) {
        triggerHaptic('error');
        setPinChangeStatus({
          type: 'error',
          msg: language === 'np' ? 'हालको पिन मिलेन।' : 'Current PIN is incorrect.'
        });
        return;
      }
    }

    if (!/^\d{4,8}$/.test(newPinAttempt)) {
      triggerHaptic('warning');
      setPinChangeStatus({
        type: 'error',
        msg: language === 'np' ? 'नयाँ पिन ४ देखि ८ अंकको संख्या हुनुपर्छ।' : 'New PIN must be 4 to 8 digits.'
      });
      return;
    }

    if (newPinAttempt !== confirmPinAttempt) {
      triggerHaptic('warning');
      setPinChangeStatus({
        type: 'error',
        msg: language === 'np' ? 'नयाँ पिन मेल खाएन।' : 'New PIN confirmation does not match.'
      });
      return;
    }

    const hash = await hashPrivacyPin(newPinAttempt);
    saveStoredPrivacyPinHash(hash);
    setStoredPinHash(hash);
    setMemoryVaultPassphrase(newPinAttempt);
    triggerHaptic('success');
    setCurrentPinAttempt('');
    setNewPinAttempt('');
    setConfirmPinAttempt('');
    setPinChangeStatus({
      type: 'success',
      msg: language === 'np' ? 'गोप्य पिन सफलतापूर्वक परिवर्तन भयो!' : 'Security PIN successfully updated!'
    });
  };

  const handleToggleLockSetting = (enabled: boolean) => {
    triggerHaptic('medium');
    setIsLockEnabled(enabled);
    localStorage.setItem('telemed_privacy_lock_enabled', String(enabled));
    onLockToggle(enabled);
  };

  const handleToggleSharedDevice = (enabled: boolean) => {
    triggerHaptic('medium');
    setSharedDevice(enabled);
    setSharedDeviceMode(enabled);
  };

  // If Lock Screen is active
  if (isLocked) {
    if (!storedPinHash) {
      return (
        <div className="w-full max-w-md mx-auto my-6 p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-xl space-y-5 animate-fade-in">
          <div className="text-center space-y-2">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 flex items-center justify-center text-white shadow-lg">
              <KeyRound className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {language === 'np' ? 'नयाँ भल्ट सुरक्षा पिन बनाउनुहोस्' : 'Set Your Health Vault PIN'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {language === 'np'
                ? 'तपाईंको मेडिकल रेकर्ड सुरक्षित राख्न ४–८ अंकको व्यक्तिगत पिन सेट गर्नुहोस्।'
                : 'Choose a personal 4–8 digit PIN to hash-protect and encrypt your local health vault.'}
            </p>
          </div>

          <form onSubmit={handleInitialPinSetup} className="space-y-3">
            <div>
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                {language === 'np' ? 'नयाँ पिन (४-८ अंक)' : 'New Vault PIN (4-8 digits)'}
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={setupPin}
                onChange={(e) => setSetupPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                required
                className="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                {language === 'np' ? 'पिन पुष्टि गर्नुहोस्' : 'Confirm Vault PIN'}
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={setupConfirmPin}
                onChange={(e) => setSetupConfirmPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                required
                className="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {errorMessage && (
              <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-xs flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={settingUpPin}
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
            >
              {settingUpPin
                ? language === 'np' ? 'सुरक्षित गरिँदैछ...' : 'Saving Vault PIN...'
                : language === 'np' ? 'पिन सेट गरी भल्ट खोल्नुहोस्' : 'Set Vault PIN & Unlock'}
            </button>
          </form>
        </div>
      );
    }

    return (
      <div className="w-full max-w-md mx-auto my-6 p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-xl text-center space-y-6 animate-fade-in select-none">
        {/* Header Icon */}
        <div className="relative mx-auto w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 flex items-center justify-center text-white shadow-lg shadow-blue-500/20">
          <Lock className="w-8 h-8" />
          <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 border-2 border-white dark:border-slate-900" />
        </div>

        {/* Title */}
        <div className="space-y-1">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            {language === 'np' ? 'सुरक्षित स्वास्थ्य रेकर्ड' : 'Protected Health Vault'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {language === 'np'
              ? 'गोपनीयताको लागि आफ्नो सुरक्षा पिन प्रविष्ट गर्नुहोस्'
              : 'Enter your personal Vault PIN to view medical records'}
          </p>
        </div>

        {/* PIN Dots Indicator */}
        <div className={`flex justify-center items-center gap-3 my-4 min-h-[24px] ${shakeError ? 'animate-shake' : ''}`}>
          {Array.from({ length: Math.max(4, pinInput.length) }).map((_, index) => {
            const isFilled = pinInput.length > index;
            return (
              <div
                key={index}
                className={`w-4 h-4 rounded-full transition-all duration-200 ${
                  isFilled
                    ? 'bg-blue-600 scale-110 shadow-sm shadow-blue-500/40 ring-4 ring-blue-500/20'
                    : 'bg-slate-200 dark:bg-slate-700'
                }`}
              />
            );
          })}
        </div>

        {/* Error Message */}
        {errorMessage && (
          <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-xs flex items-center justify-center gap-1.5 animate-fade-in">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Numeric Keypad */}
        <div className="grid grid-cols-3 gap-2.5 max-w-[280px] mx-auto pt-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleDigitPress(digit)}
              className="h-14 rounded-2xl bg-slate-100 hover:bg-slate-200 active:bg-blue-500 active:text-white dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xl font-bold transition-all active:scale-95 flex items-center justify-center cursor-pointer shadow-2xs"
            >
              {digit}
            </button>
          ))}

          <button
            type="button"
            onClick={handleClear}
            className="h-14 rounded-2xl bg-slate-100/60 hover:bg-slate-200 dark:bg-slate-800/60 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 text-xs font-semibold transition-all active:scale-95 flex items-center justify-center cursor-pointer"
          >
            Clear
          </button>

          <button
            type="button"
            onClick={() => handleDigitPress('0')}
            className="h-14 rounded-2xl bg-slate-100 hover:bg-slate-200 active:bg-blue-500 active:text-white dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xl font-bold transition-all active:scale-95 flex items-center justify-center cursor-pointer shadow-2xs"
          >
            0
          </button>

          <button
            type="button"
            onClick={handleBackspace}
            className="h-14 rounded-2xl bg-slate-100/60 hover:bg-slate-200 dark:bg-slate-800/60 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 text-xs font-semibold transition-all active:scale-95 flex items-center justify-center cursor-pointer"
          >
            Delete
          </button>
        </div>

        <div className="max-w-[280px] mx-auto pt-1">
          <button
            type="button"
            disabled={pinInput.length < 4 || verifying}
            onClick={() => verifyPin(pinInput)}
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
          >
            {verifying
              ? language === 'np' ? 'जाँच गरिँदैछ...' : 'Verifying PIN...'
              : language === 'np' ? 'भल्ट खोल्नुहोस् (Unlock)' : 'Unlock Health Vault'}
          </button>
        </div>
      </div>
    );
  }

  // Settings Modal View
  if (isSettingsOpen) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
        <div className="relative w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-2xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600">
                <Settings className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {language === 'np' ? 'गोपनीयता तथा पिन सेटिङ' : 'Privacy & Security Settings'}
              </h3>
            </div>
            <button
              onClick={handleCloseSettings}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Toggle PIN Protection */}
          <div className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                {language === 'np' ? 'पिन लक सक्रिय गर्नुहोस्' : 'Require PIN Protection'}
              </p>
              <p className="text-[11px] text-slate-500">
                {language === 'np' ? 'रेकर्ड हेर्नु अघि पिन सोध्ने' : 'Lock records when leaving the tab'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleToggleLockSetting(!isLockEnabled)}
              className={`w-12 h-6.5 rounded-full transition-colors relative cursor-pointer ${
                isLockEnabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white transition-transform transform shadow-sm ${
                  isLockEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Shared Device Mode Opt-Out */}
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  {language === 'np'
                    ? 'साझा उपकरण मोड (अफलाइन डाटा बन्द)'
                    : 'This is a shared device (disable offline PHI storage)'}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  {language === 'np'
                    ? 'सक्रिय हुँदा ब्राउजरमा कुनै पनि निजी स्वास्थ्य डाटा बचत गरिँदैन।'
                    : 'Immediately wipes local caches and prevents storing PHI in browser storage.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleToggleSharedDevice(!sharedDevice)}
              className={`w-12 h-6.5 rounded-full transition-colors relative cursor-pointer shrink-0 ${
                sharedDevice ? 'bg-amber-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white transition-transform transform shadow-sm ${
                  sharedDevice ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Change / Set PIN Form */}
          <form onSubmit={handleSavePinChange} className="space-y-3 pt-1">
            <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              {storedPinHash
                ? language === 'np' ? 'पिन परिवर्तन गर्नुहोस्' : 'Change Security PIN'
                : language === 'np' ? 'नयाँ पिन सेट गर्नुहोस्' : 'Set Security PIN'}
            </h4>

            {storedPinHash && (
              <div>
                <label className="text-[11px] text-slate-500 font-medium">Current PIN</label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={currentPinAttempt}
                  onChange={(e) => setCurrentPinAttempt(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-slate-500 font-medium">New PIN (4–8 digits)</label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={newPinAttempt}
                  onChange={(e) => setNewPinAttempt(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 font-medium">Confirm PIN</label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={confirmPinAttempt}
                  onChange={(e) => setConfirmPinAttempt(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            {pinChangeStatus.msg && (
              <div
                className={`p-2.5 rounded-xl text-xs flex items-center gap-1.5 ${
                  pinChangeStatus.type === 'success'
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                    : 'bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20'
                }`}
              >
                {pinChangeStatus.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{pinChangeStatus.msg}</span>
              </div>
            )}

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
            >
              {storedPinHash ? 'Update Vault PIN' : 'Save Vault PIN'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return null;
};
