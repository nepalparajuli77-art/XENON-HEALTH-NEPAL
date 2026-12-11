import React, { useState, useEffect } from 'react';
import {
  Megaphone,
  Type,
  Lightbulb,
  PhoneCall,
  HelpCircle,
  Save,
  RotateCcw,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  RefreshCw
} from 'lucide-react';
import {
  CmsSiteContent,
  CmsHealthAdviceItem,
  CmsFaqItem,
  EmergencyContact
} from '../types';
import { api } from '../services/api';

type CmsSubTab = 'banner' | 'hero' | 'advisories' | 'emergency' | 'faqs';

interface CmsConsoleTabViewProps {
  showToast: (msg: string) => void;
  onCmsUpdated?: (content: CmsSiteContent) => void;
}

const SUBTABS: Array<{ id: CmsSubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'banner', label: 'Announcement Banner', icon: Megaphone },
  { id: 'hero', label: 'Hero & Footer Copy', icon: Type },
  { id: 'advisories', label: 'Health Advisories', icon: Lightbulb },
  { id: 'emergency', label: 'Emergency Hotlines', icon: PhoneCall },
  { id: 'faqs', label: 'SEO FAQs', icon: HelpCircle }
];

export const CmsConsoleTabView: React.FC<CmsConsoleTabViewProps> = ({ showToast, onCmsUpdated }) => {
  const [subTab, setSubTab] = useState<CmsSubTab>('banner');
  const [draft, setDraft] = useState<CmsSiteContent | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [dirty, setDirty] = useState(false);

  const loadContent = async () => {
    setLoading(true);
    const res = await api.getCmsContent();
    if (res.success && res.content) {
      setDraft(res.content);
      setDirty(false);
    } else {
      showToast(res.error || 'Failed to load CMS configuration.');
    }
    setLoading(false);
  };

  useEffect(() => {
    loadContent();
  }, []);

  const updateDraft = (updater: (prev: CmsSiteContent) => CmsSiteContent) => {
    setDraft((prev) => {
      if (!prev) return prev;
      setDirty(true);
      return updater(prev);
    });
  };

  const handlePublish = async () => {
    if (!draft) return;
    setSaving(true);
    const res = await api.updateCmsContent(draft);
    setSaving(false);
    if (res.success && res.content) {
      setDraft(res.content);
      setDirty(false);
      onCmsUpdated?.(res.content);
      showToast('CMS content published to live portal.');
    } else {
      showToast(res.error || 'Failed to publish CMS changes.');
    }
  };

  const handleResetDefaults = async () => {
    setSaving(true);
    const res = await api.resetCmsContent();
    setSaving(false);
    setConfirmReset(false);
    if (res.success && res.content) {
      setDraft(res.content);
      setDirty(false);
      onCmsUpdated?.(res.content);
      showToast('CMS content restored to defaults.');
    } else {
      showToast(res.error || 'Failed to reset CMS content.');
    }
  };

  if (loading || !draft) {
    return (
      <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422] flex items-center justify-center gap-2 text-xs text-slate-500">
        <RefreshCw className="w-4 h-4 animate-spin" />
        <span>Loading live CMS content...</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422] flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Live Site Content Management</h2>
            {dirty ? (
              <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                Unsaved Draft
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                In Sync
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Edit public announcements, Xenon AI greeting, health tips, emergency numbers, and FAQ structured data.
            {draft.updatedAt && (
              <span className="ml-1 font-mono">
                Last published: {new Date(draft.updatedAt).toLocaleString()}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              disabled={saving}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetDefaults}
                disabled={saving}
                className="h-9 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handlePublish}
            disabled={saving}
            className="h-9 px-4 rounded-lg bg-slate-900 dark:bg-teal-600 hover:bg-slate-800 dark:hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Publishing...' : 'Publish Changes'}</span>
          </button>
        </div>
      </div>

      {/* CMS Section Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {SUBTABS.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`h-9 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer border transition-colors ${
                active
                  ? 'bg-slate-900 dark:bg-teal-600 text-white border-slate-900 dark:border-teal-600'
                  : 'bg-white dark:bg-[#0D1422] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. ANNOUNCEMENT BANNER */}
      {subTab === 'banner' && (
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422] space-y-4 text-xs">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Global Public Banner</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Displayed at the top of public patient and visitor routes when enabled.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={draft.banner.enabled}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, banner: { ...p.banner, enabled: e.target.checked } }))
                }
                className="w-4 h-4 accent-teal-600 rounded cursor-pointer"
              />
              <span className="font-bold text-slate-800 dark:text-slate-200">
                {draft.banner.enabled ? 'Enabled on Site' : 'Hidden'}
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block font-semibold mb-1.5 text-slate-700 dark:text-slate-300">Alert Severity</label>
              <select
                value={draft.banner.severity}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    banner: { ...p.banner, severity: e.target.value as CmsSiteContent['banner']['severity'] }
                  }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              >
                <option value="info">Info (Clinical Notice)</option>
                <option value="warning">Warning (Service Advisory)</option>
                <option value="emergency">Emergency (Critical Alert)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold mb-1.5 text-slate-700 dark:text-slate-300">Action Button Label</label>
              <input
                type="text"
                maxLength={48}
                placeholder="e.g. Open Hospitals"
                value={draft.banner.ctaLabel || ''}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, banner: { ...p.banner, ctaLabel: e.target.value } }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1.5 text-slate-700 dark:text-slate-300">Action Target Route</label>
              <select
                value={draft.banner.ctaTab || 'hospitals'}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, banner: { ...p.banner, ctaTab: e.target.value } }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              >
                <option value="hospitals">Hospitals Directory</option>
                <option value="doctors">Doctors Directory</option>
                <option value="xenon">Xenon AI Triage</option>
                <option value="emergency">Emergency 102 Hotlines</option>
                <option value="locationMedevac">Live GPS Radar</option>
                <option value="offlineGuide">Mountain First-Aid Guide</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold mb-1.5 text-slate-700 dark:text-slate-300">Banner Message (English)</label>
              <textarea
                rows={3}
                maxLength={260}
                value={draft.banner.text_en}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, banner: { ...p.banner, text_en: e.target.value } }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1.5 text-slate-700 dark:text-slate-300">Banner Message (Nepali)</label>
              <textarea
                rows={3}
                maxLength={260}
                value={draft.banner.text_np}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, banner: { ...p.banner, text_np: e.target.value } }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
            </div>
          </div>

          {/* Live Preview */}
          <div className="pt-2">
            <div className="text-[11px] font-semibold text-slate-500 mb-1.5">Live Preview</div>
            <div
              className={`px-4 py-2.5 rounded-lg border flex items-center justify-between gap-3 ${
                draft.banner.severity === 'emergency'
                  ? 'bg-red-600 text-white border-red-700'
                  : draft.banner.severity === 'warning'
                  ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-950 dark:text-amber-200 border-amber-300 dark:border-amber-800'
                  : 'bg-teal-50 dark:bg-teal-950/50 text-teal-950 dark:text-teal-200 border-teal-200 dark:border-teal-800'
              }`}
            >
              <div className="flex items-center gap-2 font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{draft.banner.text_en}</span>
              </div>
              {draft.banner.ctaLabel && (
                <span className="px-2.5 py-1 rounded bg-white/90 text-slate-900 text-[11px] font-bold shrink-0">
                  {draft.banner.ctaLabel} →
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. HERO & FOOTER COPY */}
      {subTab === 'hero' && (
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422] space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold mb-1.5">Platform Tagline (English)</label>
              <input
                type="text"
                maxLength={180}
                value={draft.hero.appTagline_en}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, hero: { ...p.hero, appTagline_en: e.target.value } }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1.5">Platform Tagline (Nepali)</label>
              <input
                type="text"
                maxLength={180}
                value={draft.hero.appTagline_np}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, hero: { ...p.hero, appTagline_np: e.target.value } }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold mb-1.5">Xenon AI Triage Welcome Message (English)</label>
              <textarea
                rows={5}
                maxLength={1400}
                value={draft.hero.xenonWelcome_en}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, hero: { ...p.hero, xenonWelcome_en: e.target.value } }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1.5">Xenon AI Triage Welcome Message (Nepali)</label>
              <textarea
                rows={5}
                maxLength={1400}
                value={draft.hero.xenonWelcome_np}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, hero: { ...p.hero, xenonWelcome_np: e.target.value } }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1.5">Global Footer Notice</label>
            <input
              type="text"
              maxLength={180}
              value={draft.hero.footerNotice}
              onChange={(e) =>
                updateDraft((p) => ({ ...p, hero: { ...p.hero, footerNotice: e.target.value } }))
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
          </div>
        </div>
      )}

      {/* 3. HEALTH ADVISORIES */}
      {subTab === 'advisories' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Manage daily curated bilingual health advisories displayed on the patient dashboard.
            </p>
            <button
              type="button"
              onClick={() => {
                const newAdvice: CmsHealthAdviceItem = {
                  id: `adv_${Date.now()}`,
                  category: 'wellness',
                  tag_en: 'Clinical Advisory',
                  tag_np: 'स्वास्थ्य सल्लाह',
                  title_en: 'New Health Tip',
                  title_np: 'नयाँ स्वास्थ्य सुझाव',
                  content_en: 'Stay hydrated and monitor vitals daily.',
                  content_np: 'नियमित पानी पिउनुहोस् र स्वास्थ्य जाँच गर्नुहोस्।',
                  published: true
                };
                updateDraft((p) => ({ ...p, healthAdvices: [newAdvice, ...p.healthAdvices] }));
              }}
              className="h-9 px-3.5 rounded-lg bg-slate-900 dark:bg-teal-600 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Advisory</span>
            </button>
          </div>

          <div className="space-y-3">
            {draft.healthAdvices.map((item, idx) => (
              <div
                key={item.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422] space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-slate-400">#{idx + 1}</span>
                    <select
                      value={item.category}
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          healthAdvices: p.healthAdvices.map((a) =>
                            a.id === item.id
                              ? { ...a, category: e.target.value as CmsHealthAdviceItem['category'] }
                              : a
                          )
                        }))
                      }
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold"
                    >
                      <option value="altitude">Altitude</option>
                      <option value="cardio">Cardio</option>
                      <option value="nutrition">Nutrition</option>
                      <option value="wellness">Wellness</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          healthAdvices: p.healthAdvices.map((a) =>
                            a.id === item.id ? { ...a, published: !a.published } : a
                          )
                        }))
                      }
                      className={`px-2.5 py-1 rounded border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                        item.published
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {item.published ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                      <span>{item.published ? 'Published' : 'Draft'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          healthAdvices: p.healthAdvices.filter((a) => a.id !== item.id)
                        }))
                      }
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      aria-label="Delete advisory"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <input
                    type="text"
                    placeholder="Title (English)"
                    value={item.title_en}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        healthAdvices: p.healthAdvices.map((a) =>
                          a.id === item.id ? { ...a, title_en: e.target.value } : a
                        )
                      }))
                    }
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold"
                  />
                  <input
                    type="text"
                    placeholder="Title (Nepali)"
                    value={item.title_np}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        healthAdvices: p.healthAdvices.map((a) =>
                          a.id === item.id ? { ...a, title_np: e.target.value } : a
                        )
                      }))
                    }
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                  <input
                    type="text"
                    placeholder="Tag (English)"
                    value={item.tag_en}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        healthAdvices: p.healthAdvices.map((a) =>
                          a.id === item.id ? { ...a, tag_en: e.target.value } : a
                        )
                      }))
                    }
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                  <input
                    type="text"
                    placeholder="Tag (Nepali)"
                    value={item.tag_np}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        healthAdvices: p.healthAdvices.map((a) =>
                          a.id === item.id ? { ...a, tag_np: e.target.value } : a
                        )
                      }))
                    }
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                  <textarea
                    rows={2}
                    placeholder="Content (English)"
                    value={item.content_en}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        healthAdvices: p.healthAdvices.map((a) =>
                          a.id === item.id ? { ...a, content_en: e.target.value } : a
                        )
                      }))
                    }
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                  <textarea
                    rows={2}
                    placeholder="Content (Nepali)"
                    value={item.content_np}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        healthAdvices: p.healthAdvices.map((a) =>
                          a.id === item.id ? { ...a, content_np: e.target.value } : a
                        )
                      }))
                    }
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. EMERGENCY HOTLINES */}
      {subTab === 'emergency' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Manage national rescue numbers, ambulance lines, and live service availability badges.
            </p>
            <button
              type="button"
              onClick={() => {
                const contact: EmergencyContact = {
                  name: 'Regional Emergency Helpline',
                  name_np: 'क्षेत्रीय आपतकालीन सेवा',
                  number: '102',
                  desc: '24/7 emergency medical response dispatch.',
                  badge: 'Helpline',
                  icon: 'ambulance',
                  available: true
                };
                updateDraft((p) => ({ ...p, emergencyContacts: [contact, ...p.emergencyContacts] }));
              }}
              className="h-9 px-3.5 rounded-lg bg-slate-900 dark:bg-teal-600 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Hotline</span>
            </button>
          </div>

          <div className="space-y-3">
            {draft.emergencyContacts.map((c, idx) => (
              <div
                key={`${c.name}-${idx}`}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422] space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <span className="font-mono text-[11px] font-bold text-slate-500">
                    Hotline #{idx + 1} · {c.number}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          emergencyContacts: p.emergencyContacts.map((item, i) =>
                            i === idx ? { ...item, available: item.available === false } : item
                          )
                        }))
                      }
                      className={`px-2.5 py-1 rounded border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                        c.available !== false
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                      }`}
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>{c.available !== false ? 'Online' : 'Marked Unavailable'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          emergencyContacts: p.emergencyContacts.filter((_, i) => i !== idx)
                        }))
                      }
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      aria-label="Delete hotline"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input
                    type="text"
                    placeholder="Service Name (EN)"
                    value={c.name}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        emergencyContacts: p.emergencyContacts.map((item, i) =>
                          i === idx ? { ...item, name: e.target.value } : item
                        )
                      }))
                    }
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold"
                  />
                  <input
                    type="text"
                    placeholder="Service Name (NP)"
                    value={c.name_np}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        emergencyContacts: p.emergencyContacts.map((item, i) =>
                          i === idx ? { ...item, name_np: e.target.value } : item
                        )
                      }))
                    }
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                  <input
                    type="text"
                    placeholder="Phone / Shortcode"
                    value={c.number}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        emergencyContacts: p.emergencyContacts.map((item, i) =>
                          i === idx ? { ...item, number: e.target.value } : item
                        )
                      }))
                    }
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono font-bold"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input
                    type="text"
                    placeholder="Badge Label"
                    value={c.badge || ''}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        emergencyContacts: p.emergencyContacts.map((item, i) =>
                          i === idx ? { ...item, badge: e.target.value } : item
                        )
                      }))
                    }
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                  <textarea
                    rows={1}
                    placeholder="Description"
                    value={c.desc}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        emergencyContacts: p.emergencyContacts.map((item, i) =>
                          i === idx ? { ...item, desc: e.target.value } : item
                        )
                      }))
                    }
                    className="md:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. SEO FAQS */}
      {subTab === 'faqs' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Published FAQ items automatically populate the Schema.org FAQPage JSON-LD served on public routes.
            </p>
            <button
              type="button"
              onClick={() => {
                const newFaq: CmsFaqItem = {
                  id: `faq_${Date.now()}`,
                  question: 'New Healthcare Question',
                  answer: 'Detailed answer for patients and search engines.',
                  published: true
                };
                updateDraft((p) => ({ ...p, faqs: [newFaq, ...p.faqs] }));
              }}
              className="h-9 px-3.5 rounded-lg bg-slate-900 dark:bg-teal-600 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add FAQ</span>
            </button>
          </div>

          <div className="space-y-3">
            {draft.faqs.map((faq, idx) => (
              <div
                key={faq.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422] space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-slate-400">FAQ #{idx + 1}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          faqs: p.faqs.map((f) =>
                            f.id === faq.id ? { ...f, published: !f.published } : f
                          )
                        }))
                      }
                      className={`px-2.5 py-1 rounded border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                        faq.published
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {faq.published ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                      <span>{faq.published ? 'Published' : 'Hidden'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          faqs: p.faqs.filter((f) => f.id !== faq.id)
                        }))
                      }
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      aria-label="Delete FAQ"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  placeholder="Question"
                  value={faq.question}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      faqs: p.faqs.map((f) => (f.id === faq.id ? { ...f, question: e.target.value } : f))
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold"
                />
                <textarea
                  rows={2}
                  placeholder="Answer"
                  value={faq.answer}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      faqs: p.faqs.map((f) => (f.id === faq.id ? { ...f, answer: e.target.value } : f))
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
