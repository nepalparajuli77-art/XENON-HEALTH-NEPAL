import React, { useState, useMemo } from 'react';
import {
  Building2,
  Plus,
  Edit3,
  Trash2,
  X,
  CheckCircle2,
  MapPin,
  Bed,
  PhoneCall
} from 'lucide-react';
import { Hospital } from '../types';
import { NEPAL_77_DISTRICTS, NEPAL_PROVINCES } from '../data/nepal77Hospitals';
import { api } from '../services/api';

interface HospitalsConsoleTabViewProps {
  hospitals: Hospital[];
  searchQuery: string;
  showToast: (msg: string) => void;
  onHospitalsChanged?: () => void;
}

export const HospitalsConsoleTabView: React.FC<HospitalsConsoleTabViewProps> = ({
  hospitals,
  searchQuery,
  showToast,
  onHospitalsChanged
}) => {
  const [districtFilter, setDistrictFilter] = useState<string>('all');
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingHospital, setEditingHospital] = useState<Hospital | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Hospital | null>(null);
  const [saving, setSaving] = useState(false);

  // Add hospital form
  const [newName, setNewName] = useState('');
  const [newNameNp, setNewNameNp] = useState('');
  const [newDistrict, setNewDistrict] = useState('Kathmandu');
  const [newAddress, setNewAddress] = useState('');
  const [newPhone, setNewPhone] = useState('+977-01-4000000');
  const [newEmergency, setNewEmergency] = useState('102');
  const [newType, setNewType] = useState<Hospital['type']>('Government');
  const [newBeds, setNewBeds] = useState(50);
  const [newIcu, setNewIcu] = useState(true);
  const [newOpen247, setNewOpen247] = useState(true);

  const q = searchQuery.trim().toLowerCase();

  const filteredHospitals = useMemo(() => {
    return hospitals.filter((h) => {
      if (districtFilter !== 'all' && h.district !== districtFilter) return false;
      if (!q) return true;
      return (
        h.name.toLowerCase().includes(q) ||
        (h.name_np && h.name_np.toLowerCase().includes(q)) ||
        h.district.toLowerCase().includes(q) ||
        h.address.toLowerCase().includes(q) ||
        h.type.toLowerCase().includes(q)
      );
    });
  }, [hospitals, districtFilter, q]);

  const icuCount = useMemo(() => hospitals.filter((h) => h.icu).length, [hospitals]);
  const districtsCovered = useMemo(
    () => new Set(hospitals.map((h) => h.district).filter(Boolean)).size,
    [hospitals]
  );

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSaving(true);
    const res = await api.createHospital({
      id: `hosp_${Date.now()}`,
      name: newName.trim(),
      name_np: newNameNp.trim() || newName.trim(),
      district: newDistrict,
      address: newAddress.trim() || `${newDistrict}, Nepal`,
      phone: newPhone.trim() || '+977-01-4000000',
      emergency: newEmergency.trim() || '102',
      type: newType,
      beds: Number(newBeds) || 50,
      icu: newIcu,
      open_247: newOpen247,
      rating: 4.6,
      specialties: ['Emergency & Trauma', 'General Medicine']
    });
    setSaving(false);
    if (res.success && res.hospital) {
      showToast(`Added ${res.hospital.name} (${res.hospital.district})`);
      setShowAddModal(false);
      setNewName('');
      setNewNameNp('');
      setNewAddress('');
      onHospitalsChanged?.();
    } else {
      showToast(res.error || 'Failed to add hospital.');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingHospital) return;
    setSaving(true);
    const res = await api.updateHospital(editingHospital.id, editingHospital);
    setSaving(false);
    if (res.success) {
      showToast(`Updated ${editingHospital.name}`);
      setEditingHospital(null);
      onHospitalsChanged?.();
    } else {
      showToast(res.error || 'Failed to update hospital.');
    }
  };

  const handleToggleIcu = async (h: Hospital) => {
    const res = await api.updateHospital(h.id, { icu: !h.icu });
    if (res.success) {
      showToast(`${h.name}: ICU ${!h.icu ? 'enabled' : 'disabled'}`);
      onHospitalsChanged?.();
    } else {
      showToast(res.error || 'Failed to toggle ICU flag.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setPendingDelete(null);
    const ok = await api.deleteHospital(target.id);
    if (ok) {
      showToast(`Removed ${target.name}`);
      onHospitalsChanged?.();
    } else {
      showToast('Failed to delete hospital.');
    }
  };

  return (
    <div className="space-y-4">
      {/* KPI & Filter Strip */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422]">
          <div className="text-[11px] font-semibold text-slate-500 uppercase">Total Hospitals</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums mt-1">{hospitals.length}</div>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422]">
          <div className="text-[11px] font-semibold text-slate-500 uppercase">Districts Covered</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums mt-1">{districtsCovered} / 77</div>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422]">
          <div className="text-[11px] font-semibold text-slate-500 uppercase">ICU Equipped</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
            {icuCount}
          </div>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422] flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <label className="block text-[10px] font-semibold text-slate-500 uppercase mb-1">District Filter</label>
            <select
              value={districtFilter}
              onChange={(e) => setDistrictFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold"
            >
              <option value="all">All 77 Districts ({hospitals.length})</option>
              {NEPAL_PROVINCES.map((prov) => (
                <optgroup key={prov} label={prov}>
                  {NEPAL_77_DISTRICTS.filter((d) => d.province === prov).map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="h-9 px-3.5 rounded-lg bg-slate-900 dark:bg-teal-600 hover:bg-slate-800 dark:hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0 self-end"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Hospital</span>
          </button>
        </div>
      </div>

      {/* Hospitals Registry Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-[11px] font-bold text-slate-500 uppercase">
                <th className="py-3 px-4">Hospital Facility</th>
                <th className="py-3 px-4">District</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Capacity</th>
                <th className="py-3 px-4">ICU Status</th>
                <th className="py-3 px-4">Emergency</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredHospitals.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No hospitals match the current filter.
                  </td>
                </tr>
              ) : (
                filteredHospitals.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                        <span>{h.name}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate max-w-xs">{h.address}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 font-semibold">
                        <MapPin className="w-3 h-3 text-slate-400" />
                        <span>{h.district}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {h.type}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-mono tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Bed className="w-3 h-3 text-slate-400" />
                        <span>{h.beds} beds</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleToggleIcu(h)}
                        className={`px-2 py-0.5 rounded border text-[11px] font-semibold cursor-pointer ${
                          h.icu
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {h.icu ? 'ICU Ready' : 'Standard'}
                      </button>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-mono">
                      <span className="inline-flex items-center gap-1">
                        <PhoneCall className="w-3 h-3 text-slate-400" />
                        <span>{h.emergency || h.phone}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingHospital({ ...h })}
                          className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDelete(h)}
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          aria-label={`Delete ${h.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ADD HOSPITAL MODAL */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold">Add Hospital to Registry</h3>
              <button type="button" onClick={() => setShowAddModal(false)} className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSubmit} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Hospital Name (EN) *</label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="District Hospital"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Hospital Name (NP)</label>
                  <input
                    type="text"
                    value={newNameNp}
                    onChange={(e) => setNewNameNp(e.target.value)}
                    placeholder="जिल्ला अस्पताल"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">District *</label>
                  <select
                    value={newDistrict}
                    onChange={(e) => setNewDistrict(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    {NEPAL_77_DISTRICTS.map((d) => (
                      <option key={d.id} value={d.name}>
                        {d.name} ({d.province})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Facility Type</label>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as Hospital['type'])}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    <option value="Government">Government</option>
                    <option value="Teaching">Teaching</option>
                    <option value="Private">Private</option>
                    <option value="Non-Profit">Non-Profit</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Address</label>
                <input
                  type="text"
                  value={newAddress}
                  onChange={(e) => setNewAddress(e.target.value)}
                  placeholder="Ward, Municipality, District"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Phone</label>
                  <input
                    type="text"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Emergency</label>
                  <input
                    type="text"
                    value={newEmergency}
                    onChange={(e) => setNewEmergency(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Beds</label>
                  <input
                    type="number"
                    value={newBeds}
                    onChange={(e) => setNewBeds(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
              </div>
              <div className="flex items-center gap-6 pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={newIcu} onChange={(e) => setNewIcu(e.target.checked)} className="accent-teal-600" />
                  <span className="font-semibold">ICU Facility</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={newOpen247} onChange={(e) => setNewOpen247(e.target.checked)} className="accent-teal-600" />
                  <span className="font-semibold">Open 24/7</span>
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-teal-600 text-white font-bold cursor-pointer disabled:opacity-50">
                  {saving ? 'Saving...' : 'Create Hospital'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT HOSPITAL MODAL */}
      {editingHospital && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold">Edit Hospital Facility</h3>
              <button type="button" onClick={() => setEditingHospital(null)} className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Hospital Name (EN)</label>
                <input
                  type="text"
                  required
                  value={editingHospital.name}
                  onChange={(e) => setEditingHospital({ ...editingHospital, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">District</label>
                  <select
                    value={editingHospital.district}
                    onChange={(e) => setEditingHospital({ ...editingHospital, district: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    {NEPAL_77_DISTRICTS.map((d) => (
                      <option key={d.id} value={d.name}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Beds</label>
                  <input
                    type="number"
                    value={editingHospital.beds}
                    onChange={(e) => setEditingHospital({ ...editingHospital, beds: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Address</label>
                <input
                  type="text"
                  value={editingHospital.address}
                  onChange={(e) => setEditingHospital({ ...editingHospital, address: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Phone</label>
                  <input
                    type="text"
                    value={editingHospital.phone}
                    onChange={(e) => setEditingHospital({ ...editingHospital, phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Emergency</label>
                  <input
                    type="text"
                    value={editingHospital.emergency}
                    onChange={(e) => setEditingHospital({ ...editingHospital, emergency: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
              </div>
              <div className="flex items-center gap-6 pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingHospital.icu}
                    onChange={(e) => setEditingHospital({ ...editingHospital, icu: e.target.checked })}
                    className="accent-teal-600"
                  />
                  <span className="font-semibold">ICU Facility</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingHospital.open_247}
                    onChange={(e) => setEditingHospital({ ...editingHospital, open_247: e.target.checked })}
                    className="accent-teal-600"
                  />
                  <span className="font-semibold">Open 24/7</span>
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setEditingHospital(null)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-teal-600 text-white font-bold cursor-pointer disabled:opacity-50">
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE HOSPITAL MODAL */}
      {pendingDelete && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4 text-xs">
            <h3 className="text-sm font-bold">Remove Hospital</h3>
            <p className="text-slate-600 dark:text-slate-300">
              Remove <strong>{pendingDelete.name}</strong> ({pendingDelete.district}) from the public directory?
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button type="button" onClick={() => setPendingDelete(null)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
