import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  Plus,
  RotateCcw,
  Send,
  Smartphone,
  Trash2
} from 'lucide-react';
import type { CmsSiteContent, EmergencyContact } from '../types';
import { cmsApi, type CmsDraftItem, type CmsRole } from './cmsApi';
import { SitemapConsoleTabView } from '../components/SitemapConsoleTabView';

interface CmsContentViewsProps {
  section: 'emergency' | 'guides' | 'seo';
  role: CmsRole;
  showToast: (msg: string) => void;
  onQueuedChange: () => void;
  runWithStepUp: (label: string, action: () => Promise<void>) => Promise<void>;
}

export const CmsContentViews: React.FC<CmsContentViewsProps> = ({
  section,
  role,
  showToast,
  onQueuedChange,
  runWithStepUp
}) => {
  const [liveContent, setLiveContent] = useState<CmsSiteContent | null>(null);
  const [draftContent, setDraftContent] = useState<CmsSiteContent | null>(null);
  const [drafts, setDrafts] = useState<CmsDraftItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [reason, setReason] = useState('');
  const [nepaliPending, setNepaliPending] = useState(false);
  const [previewLang, setPreviewLang] = useState<'en' | 'np'>('en');
  const [showDiff, setShowDiff] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const canEdit = role === 'owner' || role === 'clinical_reviewer' || role === 'content_editor';

  const loadContent = async () => {
    setLoading(true);
    try {
      const res = await cmsApi.getContentDrafts();
      setLiveContent(res.liveContent);
      setDraftContent(JSON.parse(JSON.stringify(res.liveContent)));
      setDrafts(res.drafts || []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load content.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (section !== 'seo') {
      loadContent();
    }
  }, [section]);

  const changedFields = useMemo(() => {
    if (!liveContent || !draftContent) return [] as string[];
    const changes: string[] = [];
    if (JSON.stringify(liveContent.banner) !== JSON.stringify(draftContent.banner)) {
      changes.push('Emergency & platform banner');
    }
    if (JSON.stringify(liveContent.emergencyContacts) !== JSON.stringify(draftContent.emergencyContacts)) {
      changes.push('Emergency helplines & ambulance numbers');
    }
    if (JSON.stringify(liveContent.hero) !== JSON.stringify(draftContent.hero)) {
      changes.push('Xenon AI welcome & hero copy');
    }
    if (JSON.stringify(liveContent.healthAdvices) !== JSON.stringify(draftContent.healthAdvices)) {
      changes.push('Offline & altitude health guides');
    }
    if (JSON.stringify(liveContent.faqs) !== JSON.stringify(draftContent.faqs)) {
      changes.push('Patient FAQs');
    }
    return changes;
  }, [liveContent, draftContent]);

  if (section === 'seo') {
    return <SitemapConsoleTabView showToast={showToast} />;
  }

  if (loading || !draftContent || !liveContent) {
    return (
      <div className="p-6 rounded-xl border text-sm" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)', color: 'var(--cms-ink-muted)' }}>
        Loading bilingual content workspace...
      </div>
    );
  }

  const isEmergencySection = section === 'emergency';

  const handleStageDraft = async () => {
    setError('');
    if (changedFields.length === 0) {
      setError('Make a change before submitting to the review queue.');
      return;
    }
    if (reason.trim().length < 6) {
      setError('Explain why you are changing this (at least 6 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const resourceType = isEmergencySection ? 'emergency' : 'advice';
      await cmsApi.stageDraft({
        resourceType,
        title: changedFields.join(', '),
        payload: draftContent,
        safetyCritical: true,
        nepaliPending,
        reason: reason.trim()
      });
      setReason('');
      setNepaliPending(false);
      setShowDiff(false);
      showToast('Submitted to Review Queue. A second reviewer must approve before publishing.');
      onQueuedChange();
      await loadContent();
    } catch (err: any) {
      setError(err?.message || 'Unable to submit draft.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDirectFaqPublish = async () => {
    setError('');
    if (reason.trim().length < 6) {
      setError('Enter a short change reason (at least 6 characters).');
      return;
    }
    setSubmitting(true);
    try {
      const res = await cmsApi.publishNonCriticalContent({
        ...draftContent,
        reason: reason.trim(),
        safetyCritical: false
      });
      setLiveContent(res.content);
      setDraftContent(JSON.parse(JSON.stringify(res.content)));
      setReason('');
      showToast(`Published. Receipt ${res.receiptId} saved to the audit log.`);
    } catch (err: any) {
      setError(err?.message || 'Direct publish failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDiscardChanges = () => {
    setDraftContent(JSON.parse(JSON.stringify(liveContent)));
    setReason('');
    setNepaliPending(false);
    setShowDiff(false);
    setError('');
  };

  const handleResetDefaults = async () => {
    await runWithStepUp('Restore default clinical content', async () => {
      const res = await cmsApi.resetContent('Owner restored clinical baseline defaults');
      setLiveContent(res.content);
      setDraftContent(JSON.parse(JSON.stringify(res.content)));
      showToast(`Published defaults. Receipt ${res.receiptId} saved to the audit log.`);
    });
  };

  const pendingForSection = drafts.filter((d) => d.status === 'pending_review');

  return (
    <div className="space-y-6 pb-40">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
              {isEmergencySection ? 'Emergency numbers & alert banner' : 'Offline guides, hero & FAQs'}
            </h1>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-red-600/10 text-red-700 dark:text-red-300 border border-red-600/20">
              <AlertTriangle className="w-3 h-3" />
              Safety-critical · Two-person approval
            </span>
          </div>
          <p className="text-xs mt-1" style={{ color: 'var(--cms-ink-muted)' }}>
            Last published: {liveContent.updatedAt ? new Date(liveContent.updatedAt).toLocaleString() : 'Default baseline'}
            {liveContent.updatedBy ? ` by ${liveContent.updatedBy}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {role === 'owner' && (
            <button
              type="button"
              onClick={handleResetDefaults}
              className="min-h-[40px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              style={{ borderColor: 'var(--cms-line)', backgroundColor: 'var(--cms-surface)' }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restore defaults</span>
            </button>
          )}
        </div>
      </div>

      {pendingForSection.length > 0 && (
        <div className="p-3.5 rounded-xl border border-amber-600/30 bg-amber-500/10 text-xs flex items-center justify-between gap-3">
          <span>
            {pendingForSection.length} safety-critical draft(s) are currently awaiting a second reviewer in the Review Queue.
          </span>
        </div>
      )}

      {isEmergencySection ? (
        <div className="space-y-5">
          {/* Safety-critical Banner (left red edge) */}
          <section
            className="rounded-xl border border-l-4 border-l-red-600 p-5 space-y-4"
            style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Global alert banner</h2>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={draftContent.banner.enabled}
                    onChange={(e) =>
                      setDraftContent({
                        ...draftContent,
                        banner: { ...draftContent.banner, enabled: e.target.checked }
                      })
                    }
                    className="w-4 h-4 accent-blue-600"
                  />
                  <span>Banner enabled</span>
                </label>
                <select
                  disabled={!canEdit}
                  value={draftContent.banner.severity}
                  onChange={(e) =>
                    setDraftContent({
                      ...draftContent,
                      banner: { ...draftContent.banner, severity: e.target.value as any }
                    })
                  }
                  className="min-h-[36px] px-2.5 rounded-lg border text-xs"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                >
                  <option value="info">Info</option>
                  <option value="warning">Warning</option>
                  <option value="emergency">Emergency</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                  English
                </label>
                <textarea
                  rows={3}
                  disabled={!canEdit}
                  value={draftContent.banner.text_en}
                  onChange={(e) =>
                    setDraftContent({
                      ...draftContent,
                      banner: { ...draftContent.banner, text_en: e.target.value }
                    })
                  }
                  className="w-full p-3 rounded-lg border text-base leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                  नेपाली (Nepali)
                </label>
                <textarea
                  rows={3}
                  disabled={!canEdit}
                  value={draftContent.banner.text_np}
                  onChange={(e) =>
                    setDraftContent({
                      ...draftContent,
                      banner: { ...draftContent.banner, text_np: e.target.value }
                    })
                  }
                  className="w-full p-3 rounded-lg border text-base focus:outline-none focus:ring-2 focus:ring-blue-600"
                  style={{
                    backgroundColor: 'var(--cms-raised)',
                    borderColor: 'var(--cms-line)',
                    fontFamily: '"Noto Sans Devanagari", "DM Sans", sans-serif',
                    lineHeight: 1.6
                  }}
                />
              </div>
            </div>
          </section>

          {/* Emergency Helplines */}
          <section
            className="rounded-xl border border-l-4 border-l-red-600 p-5 space-y-4"
            style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Emergency helplines &amp; ambulance numbers</h2>
                <p className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>
                  Displayed across Emergency 102 and SOS triage alerts.
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const next: EmergencyContact = {
                      name: 'New Emergency Hotline',
                      name_np: 'नयाँ आपतकालीन नम्बर',
                      number: '102',
                      desc: '24/7 dispatch service',
                      badge: 'Helpline',
                      available: true
                    };
                    setDraftContent({
                      ...draftContent,
                      emergencyContacts: [...draftContent.emergencyContacts, next]
                    });
                  }}
                  className="min-h-[40px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  style={{ borderColor: 'var(--cms-line)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add helpline</span>
                </button>
              )}
            </div>

            <div className="space-y-3">
              {draftContent.emergencyContacts.map((contact, idx) => (
                <div
                  key={`${contact.name}-${idx}`}
                  className="p-4 rounded-xl border grid grid-cols-1 lg:grid-cols-12 gap-3 items-start"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                >
                  <div className="lg:col-span-3 space-y-2">
                    <label className="block text-[11px] font-medium" style={{ color: 'var(--cms-ink-muted)' }}>
                      Service name (EN)
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={contact.name}
                      onChange={(e) => {
                        const copy = [...draftContent.emergencyContacts];
                        copy[idx] = { ...copy[idx], name: e.target.value };
                        setDraftContent({ ...draftContent, emergencyContacts: copy });
                      }}
                      className="w-full min-h-[40px] px-3 rounded-lg border text-sm"
                      style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
                    />
                  </div>
                  <div className="lg:col-span-3 space-y-2">
                    <label className="block text-[11px] font-medium" style={{ color: 'var(--cms-ink-muted)' }}>
                      नेपाली नाम
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={contact.name_np}
                      onChange={(e) => {
                        const copy = [...draftContent.emergencyContacts];
                        copy[idx] = { ...copy[idx], name_np: e.target.value };
                        setDraftContent({ ...draftContent, emergencyContacts: copy });
                      }}
                      className="w-full min-h-[40px] px-3 rounded-lg border text-base"
                      style={{
                        backgroundColor: 'var(--cms-surface)',
                        borderColor: 'var(--cms-line)',
                        fontFamily: '"Noto Sans Devanagari", "DM Sans", sans-serif'
                      }}
                    />
                  </div>
                  <div className="lg:col-span-2 space-y-2">
                    <label className="block text-[11px] font-medium" style={{ color: 'var(--cms-ink-muted)' }}>
                      Phone number
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={contact.number}
                      onChange={(e) => {
                        const copy = [...draftContent.emergencyContacts];
                        copy[idx] = { ...copy[idx], number: e.target.value };
                        setDraftContent({ ...draftContent, emergencyContacts: copy });
                      }}
                      className="w-full min-h-[40px] px-3 rounded-lg border font-mono text-sm font-semibold"
                      style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
                    />
                  </div>
                  <div className="lg:col-span-3 space-y-2">
                    <label className="block text-[11px] font-medium" style={{ color: 'var(--cms-ink-muted)' }}>
                      Notes
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={contact.desc}
                      onChange={(e) => {
                        const copy = [...draftContent.emergencyContacts];
                        copy[idx] = { ...copy[idx], desc: e.target.value };
                        setDraftContent({ ...draftContent, emergencyContacts: copy });
                      }}
                      className="w-full min-h-[40px] px-3 rounded-lg border text-sm"
                      style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
                    />
                  </div>
                  <div className="lg:col-span-1 flex items-end justify-end pt-6">
                    {canEdit && draftContent.emergencyContacts.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const copy = draftContent.emergencyContacts.filter((_, i) => i !== idx);
                          setDraftContent({ ...draftContent, emergencyContacts: copy });
                        }}
                        aria-label={`Remove ${contact.name}`}
                        className="min-h-[40px] min-w-[40px] rounded-lg text-red-600 hover:bg-red-500/10 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Hero / Xenon Welcome */}
          <section
            className="rounded-xl border border-l-4 border-l-red-600 p-5 space-y-4"
            style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
          >
            <h2 className="text-sm font-semibold">Xenon AI clinical greeting &amp; tagline</h2>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--cms-ink-muted)' }}>
                    App tagline (EN)
                  </label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={draftContent.hero.appTagline_en}
                    onChange={(e) =>
                      setDraftContent({
                        ...draftContent,
                        hero: { ...draftContent.hero, appTagline_en: e.target.value }
                      })
                    }
                    className="w-full min-h-[40px] px-3 rounded-lg border text-sm"
                    style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--cms-ink-muted)' }}>
                    Xenon welcome message (EN)
                  </label>
                  <textarea
                    rows={3}
                    disabled={!canEdit}
                    value={draftContent.hero.xenonWelcome_en}
                    onChange={(e) =>
                      setDraftContent({
                        ...draftContent,
                        hero: { ...draftContent.hero, xenonWelcome_en: e.target.value }
                      })
                    }
                    className="w-full p-3 rounded-lg border text-base leading-relaxed"
                    style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--cms-ink-muted)' }}>
                    एप ट्यागलाइन (NP)
                  </label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={draftContent.hero.appTagline_np}
                    onChange={(e) =>
                      setDraftContent({
                        ...draftContent,
                        hero: { ...draftContent.hero, appTagline_np: e.target.value }
                      })
                    }
                    className="w-full min-h-[40px] px-3 rounded-lg border text-base"
                    style={{
                      backgroundColor: 'var(--cms-raised)',
                      borderColor: 'var(--cms-line)',
                      fontFamily: '"Noto Sans Devanagari", "DM Sans", sans-serif'
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--cms-ink-muted)' }}>
                    जेनोन स्वागत सन्देश (NP)
                  </label>
                  <textarea
                    rows={3}
                    disabled={!canEdit}
                    value={draftContent.hero.xenonWelcome_np}
                    onChange={(e) =>
                      setDraftContent({
                        ...draftContent,
                        hero: { ...draftContent.hero, xenonWelcome_np: e.target.value }
                      })
                    }
                    className="w-full p-3 rounded-lg border text-base"
                    style={{
                      backgroundColor: 'var(--cms-raised)',
                      borderColor: 'var(--cms-line)',
                      fontFamily: '"Noto Sans Devanagari", "DM Sans", sans-serif',
                      lineHeight: 1.6
                    }}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Offline Health Guides */}
          <section
            className="rounded-xl border border-l-4 border-l-red-600 p-5 space-y-4"
            style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Clinical &amp; altitude first-aid cards</h2>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftContent({
                      ...draftContent,
                      healthAdvices: [
                        ...draftContent.healthAdvices,
                        {
                          id: `adv_${Date.now()}`,
                          category: 'altitude',
                          tag_en: 'Safety',
                          tag_np: 'सुरक्षा',
                          title_en: 'New Clinical Guide',
                          title_np: 'नयाँ क्लिनिकल गाइड',
                          content_en: '',
                          content_np: '',
                          published: true
                        }
                      ]
                    });
                  }}
                  className="min-h-[40px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  style={{ borderColor: 'var(--cms-line)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add guide</span>
                </button>
              )}
            </div>

            <div className="space-y-4">
              {draftContent.healthAdvices.map((item, idx) => (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border space-y-3"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <select
                        disabled={!canEdit}
                        value={item.category}
                        onChange={(e) => {
                          const copy = [...draftContent.healthAdvices];
                          copy[idx] = { ...copy[idx], category: e.target.value as any };
                          setDraftContent({ ...draftContent, healthAdvices: copy });
                        }}
                        className="min-h-[36px] px-2.5 rounded-lg border text-xs"
                        style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
                      >
                        <option value="altitude">Altitude</option>
                        <option value="cardio">Cardio</option>
                        <option value="nutrition">Nutrition</option>
                        <option value="wellness">Wellness</option>
                      </select>
                      <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={item.published}
                          onChange={(e) => {
                            const copy = [...draftContent.healthAdvices];
                            copy[idx] = { ...copy[idx], published: e.target.checked };
                            setDraftContent({ ...draftContent, healthAdvices: copy });
                          }}
                          className="w-4 h-4 accent-blue-600"
                        />
                        <span>Published</span>
                      </label>
                    </div>

                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setDraftContent({
                            ...draftContent,
                            healthAdvices: draftContent.healthAdvices.filter((_, i) => i !== idx)
                          });
                        }}
                        className="min-h-[36px] px-2.5 rounded-lg text-xs text-red-600 hover:bg-red-500/10 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={item.title_en}
                        onChange={(e) => {
                          const copy = [...draftContent.healthAdvices];
                          copy[idx] = { ...copy[idx], title_en: e.target.value };
                          setDraftContent({ ...draftContent, healthAdvices: copy });
                        }}
                        placeholder="Title (EN)"
                        className="w-full min-h-[40px] px-3 rounded-lg border text-sm font-medium"
                        style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
                      />
                      <textarea
                        rows={3}
                        disabled={!canEdit}
                        value={item.content_en}
                        onChange={(e) => {
                          const copy = [...draftContent.healthAdvices];
                          copy[idx] = { ...copy[idx], content_en: e.target.value };
                          setDraftContent({ ...draftContent, healthAdvices: copy });
                        }}
                        placeholder="Clinical steps (EN)"
                        className="w-full p-3 rounded-lg border text-sm leading-relaxed"
                        style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
                      />
                    </div>
                    <div className="space-y-2">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={item.title_np}
                        onChange={(e) => {
                          const copy = [...draftContent.healthAdvices];
                          copy[idx] = { ...copy[idx], title_np: e.target.value };
                          setDraftContent({ ...draftContent, healthAdvices: copy });
                        }}
                        placeholder="शीर्षक (NP)"
                        className="w-full min-h-[40px] px-3 rounded-lg border text-base font-medium"
                        style={{
                          backgroundColor: 'var(--cms-surface)',
                          borderColor: 'var(--cms-line)',
                          fontFamily: '"Noto Sans Devanagari", "DM Sans", sans-serif'
                        }}
                      />
                      <textarea
                        rows={3}
                        disabled={!canEdit}
                        value={item.content_np}
                        onChange={(e) => {
                          const copy = [...draftContent.healthAdvices];
                          copy[idx] = { ...copy[idx], content_np: e.target.value };
                          setDraftContent({ ...draftContent, healthAdvices: copy });
                        }}
                        placeholder="नेपाली विवरण"
                        className="w-full p-3 rounded-lg border text-base"
                        style={{
                          backgroundColor: 'var(--cms-surface)',
                          borderColor: 'var(--cms-line)',
                          fontFamily: '"Noto Sans Devanagari", "DM Sans", sans-serif',
                          lineHeight: 1.6
                        }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Standard FAQs (non-safety-critical) */}
          <section
            className="rounded-xl border p-5 space-y-4"
            style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Patient FAQs</h2>
                <p className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>
                  Non-safety-critical informational entries.
                </p>
              </div>
              {canEdit && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDraftContent({
                        ...draftContent,
                        faqs: [
                          ...draftContent.faqs,
                          { id: `faq_${Date.now()}`, question: '', answer: '', published: true }
                        ]
                      });
                    }}
                    className="min-h-[40px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    style={{ borderColor: 'var(--cms-line)' }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add FAQ</span>
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-3">
              {draftContent.faqs.map((faq, idx) => (
                <div
                  key={faq.id}
                  className="p-3.5 rounded-xl border space-y-2"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={faq.question}
                      onChange={(e) => {
                        const copy = [...draftContent.faqs];
                        copy[idx] = { ...copy[idx], question: e.target.value };
                        setDraftContent({ ...draftContent, faqs: copy });
                      }}
                      placeholder="Question"
                      className="flex-1 min-h-[40px] px-3 rounded-lg border text-sm font-medium"
                      style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
                    />
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setDraftContent({
                            ...draftContent,
                            faqs: draftContent.faqs.filter((_, i) => i !== idx)
                          });
                        }}
                        className="min-h-[40px] min-w-[40px] rounded-lg text-red-600 hover:bg-red-500/10 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    disabled={!canEdit}
                    value={faq.answer}
                    onChange={(e) => {
                      const copy = [...draftContent.faqs];
                      copy[idx] = { ...copy[idx], answer: e.target.value };
                      setDraftContent({ ...draftContent, faqs: copy });
                    }}
                    placeholder="Answer"
                    className="w-full p-3 rounded-lg border text-sm"
                    style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
                  />
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Live Phone Preview */}
      <section
        className="rounded-xl border p-5 space-y-3"
        style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-sm font-semibold">Mobile preview</h2>
          </div>
          <div className="inline-flex rounded-lg border overflow-hidden" style={{ borderColor: 'var(--cms-line)' }}>
            <button
              type="button"
              onClick={() => setPreviewLang('en')}
              className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${previewLang === 'en' ? 'bg-blue-600 text-white' : ''}`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setPreviewLang('np')}
              className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${previewLang === 'np' ? 'bg-blue-600 text-white' : ''}`}
            >
              NP
            </button>
          </div>
        </div>

        <div
          className="max-w-sm rounded-2xl border p-4 space-y-3"
          style={{
            backgroundColor: 'var(--cms-canvas)',
            borderColor: 'var(--cms-line)',
            fontFamily: previewLang === 'np' ? '"Noto Sans Devanagari", "DM Sans", sans-serif' : undefined
          }}
        >
          {draftContent.banner.enabled && (
            <div
              className={`p-3 rounded-xl text-xs font-medium border ${
                draftContent.banner.severity === 'emergency'
                  ? 'bg-red-600 text-white border-red-700'
                  : 'bg-blue-600/10 border-blue-600/20'
              }`}
            >
              {previewLang === 'np' ? draftContent.banner.text_np : draftContent.banner.text_en}
            </div>
          )}

          <div className="p-3 rounded-xl border space-y-1.5" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
            <div className="text-xs font-bold">
              {previewLang === 'np' ? draftContent.hero.appTagline_np : draftContent.hero.appTagline_en}
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--cms-ink-muted)' }}>
              {previewLang === 'np' ? draftContent.hero.xenonWelcome_np : draftContent.hero.xenonWelcome_en}
            </p>
          </div>

          <div className="space-y-1.5">
            {draftContent.emergencyContacts.slice(0, 3).map((c, idx) => (
              <div
                key={idx}
                className="px-3 py-2 rounded-lg border flex items-center justify-between text-xs"
                style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
              >
                <span className="font-medium">{previewLang === 'np' ? c.name_np : c.name}</span>
                <span className="font-mono font-bold text-red-600">{c.number}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Sliding Change Tray */}
      {changedFields.length > 0 && canEdit && (
        <div
          className="fixed bottom-4 left-4 right-4 md:left-[264px] z-30 max-w-4xl rounded-2xl border p-4 shadow-2xl transition-transform duration-150 ease-out"
          style={{
            backgroundColor: 'var(--cms-surface)',
            borderColor: 'var(--cms-primary)'
          }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--cms-line)' }}>
            <div>
              <div className="text-xs font-bold text-blue-600 dark:text-blue-400">
                Change tray: {changedFields.length} section{changedFields.length > 1 ? 's' : ''} staged
              </div>
              <div className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>
                {changedFields.join(' · ')}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowDiff((prev) => !prev)}
                className="min-h-[36px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                style={{ borderColor: 'var(--cms-line)' }}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{showDiff ? 'Hide diff' : 'View diff'}</span>
              </button>
              <button
                type="button"
                onClick={handleDiscardChanges}
                className="min-h-[36px] px-3 rounded-lg border text-xs font-medium cursor-pointer"
                style={{ borderColor: 'var(--cms-line)' }}
              >
                Discard
              </button>
            </div>
          </div>

          {showDiff && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-3 text-[11px] font-mono max-h-48 overflow-y-auto">
              <pre className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/20 whitespace-pre-wrap">
                {JSON.stringify(liveContent, null, 2).slice(0, 1800)}
              </pre>
              <pre className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 whitespace-pre-wrap">
                {JSON.stringify(draftContent, null, 2).slice(0, 1800)}
              </pre>
            </div>
          )}

          <div className="mt-3 flex flex-col lg:flex-row lg:items-center gap-3">
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why are you changing this? (required)"
              className="flex-1 min-h-[40px] px-3 rounded-lg border text-sm"
              style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
            />

            <label className="inline-flex items-center gap-2 text-xs whitespace-nowrap cursor-pointer">
              <input
                type="checkbox"
                checked={nepaliPending}
                onChange={(e) => setNepaliPending(e.target.checked)}
                className="w-4 h-4 accent-amber-600"
              />
              <span>Nepali translation pending</span>
            </label>

            <div className="flex items-center gap-2">
              {!isEmergencySection &&
                changedFields.length === 1 &&
                changedFields[0] === 'Patient FAQs' &&
                (role === 'owner' || role === 'clinical_reviewer') && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleDirectFaqPublish}
                    className="min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold cursor-pointer"
                    style={{ borderColor: 'var(--cms-line)' }}
                  >
                    Publish FAQ directly
                  </button>
                )}

              <button
                type="button"
                disabled={submitting}
                onClick={handleStageDraft}
                className="min-h-[40px] px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{submitting ? 'Submitting...' : 'Submit for review'}</span>
              </button>
            </div>
          </div>

          {error && <p className="mt-2 text-xs font-medium text-red-600">{error}</p>}
        </div>
      )}
    </div>
  );
};
