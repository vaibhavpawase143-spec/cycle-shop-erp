import { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import apiClient from '../../api/client';
import CreatableSelectField from './CreatableSelectField';

const DEFAULT_SIZES = ['12T', '14T', '16T', '20T', '24T', '26T', '27.5T', '29T', '700C'];
const DEFAULT_COLOURS = ['Matte Black', 'Glossy Black', 'Red', 'Blue', 'Neon Green', 'White', 'Grey', 'Orange', 'Pink', 'Yellow', 'Silver'];
const DEFAULT_GEAR_BRAKES = [
  'Single Speed / Caliper',
  'Single Speed / V-Brake',
  'Single Speed / Mechanical Disc',
  '7 Speed / Mechanical Disc',
  '18 Speed / V-Brake',
  '21 Speed / Mechanical Disc',
  '21 Speed / Hydraulic Disc',
  '24 Speed / Hydraulic Disc',
  '27 Speed / Hydraulic Disc',
];

export default function QuickAddModelModal({ isOpen, onClose, onCreated }) {
  const [companies, setCompanies] = useState([]);
  const [brands, setBrands] = useState([]);
  const [categories, setCategories] = useState([]);
  const [attributes, setAttributes] = useState([]);

  const [companyName, setCompanyName] = useState('');
  const [brandName, setBrandName] = useState('');
  const [modelName, setModelName] = useState('');
  const [categoryName, setCategoryName] = useState('MTB (Mountain Bike)');
  const [size, setSize] = useState('27.5T');
  const [colour, setColour] = useState('Matte Black');
  const [gearBrake, setGearBrake] = useState('21 Speed / Mechanical Disc');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setModelName('');
    Promise.all([
      apiClient.get('/masters/companies'),
      apiClient.get('/masters/brands'),
      apiClient.get('/masters/categories'),
      apiClient.get('/masters/attributes'),
    ])
      .then(([coRes, brRes, catRes, attrRes]) => {
        const coList = (coRes.data?.companies || []).filter((c) => c.is_active !== false);
        const brList = (brRes.data?.brands || []).filter((b) => b.is_active !== false);
        const catList = (catRes.data?.categories || []).filter((c) => c.is_active !== false);
        setCompanies(coList);
        setBrands(brList);
        setCategories(catList);
        setAttributes(attrRes.data?.attributes || []);
        if (!companyName && coList[0]?.name) setCompanyName(coList[0].name);
        if (!brandName && brList[0]?.name) setBrandName(brList[0].name);
        if (catList[0]?.name && !catList.some((c) => c.name === categoryName)) {
          setCategoryName(catList[0].name);
        }
      })
      .catch(() => {
        // Keep static fallback options usable
      });
  }, [isOpen]);

  if (!isOpen) return null;

  const attrValues = (type, fallback) => {
    const list = attributes.filter((a) => a.attribute_type === type && a.is_active).map((a) => a.value);
    return list.length > 0 ? list : fallback;
  };

  const matchedCompany = companies.find((c) => c.name.toLowerCase() === companyName.trim().toLowerCase());
  const companyBrandOptions = matchedCompany
    ? brands.filter((b) => b.company_id === matchedCompany.id).map((b) => b.name)
    : brands.map((b) => b.name);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!companyName.trim() || !brandName.trim() || !modelName.trim() || !categoryName.trim()) {
      setError('Company, Brand, Model Name, and Category are required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const matchedBrand = brands.find(
        (b) =>
          b.name.toLowerCase() === brandName.trim().toLowerCase() &&
          (!matchedCompany || b.company_id === matchedCompany.id)
      );
      const matchedCat = categories.find((c) => c.name.toLowerCase() === categoryName.trim().toLowerCase());
      const isElectric = /e-cycle|electric|lectro|emotorad|motovolt|heileo|nexzu/i.test(
        `${categoryName} ${brandName} ${modelName}`
      );

      const { data } = await apiClient.post('/masters/models', {
        company_id: matchedCompany?.id || null,
        new_company_name: matchedCompany ? '' : companyName.trim(),
        brand_id: matchedBrand?.id || null,
        new_brand_name: matchedBrand ? '' : brandName.trim(),
        category_id: matchedCat?.id || null,
        new_category_name: matchedCat ? '' : categoryName.trim(),
        name: modelName.trim(),
        variant_size: size.trim() || '26T',
        variant_color: colour.trim() || 'Matte Black',
        gear_brake: gearBrake.trim() || null,
        is_electric: isElectric,
      });

      if (onCreated) await onCreated(data);
      onClose();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to add cycle model.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-[#0F3D91]" />
            <h3 className="text-sm font-bold text-slate-900">Quick Add Cycle Model (7-Column Master)</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 p-5 overflow-y-auto">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <CreatableSelectField
              label="1. Company *"
              required
              value={companyName}
              options={companies.map((c) => c.name)}
              placeholder="Type new company..."
              onChange={(val) => {
                setCompanyName(val);
                const comp = companies.find((c) => c.name.toLowerCase() === val.trim().toLowerCase());
                if (comp) {
                  const firstB = brands.find((b) => b.company_id === comp.id);
                  if (firstB) setBrandName(firstB.name);
                }
              }}
            />
            <CreatableSelectField
              label="2. Brand *"
              required
              value={brandName}
              options={companyBrandOptions.length > 0 ? companyBrandOptions : brands.map((b) => b.name)}
              placeholder="Type new brand..."
              onChange={setBrandName}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">3. Model Name *</label>
              <input
                type="text"
                required
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                placeholder="e.g. Sprint Hustler 27.5T"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <CreatableSelectField
              label="4. Category *"
              required
              value={categoryName}
              options={categories.map((c) => c.name)}
              placeholder="Type new category..."
              onChange={setCategoryName}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <CreatableSelectField
              label="5. Size *"
              value={size}
              options={attrValues('WHEEL_SIZE', DEFAULT_SIZES)}
              quickPills={['20T', '24T', '26T', '27.5T', '29T', '700C']}
              placeholder="e.g. 27.5T"
              onChange={setSize}
            />
            <CreatableSelectField
              label="6. Colour *"
              value={colour}
              options={attrValues('COLOUR', DEFAULT_COLOURS)}
              quickPills={['Matte Black', 'Red', 'Blue', 'White']}
              placeholder="e.g. Matte Black"
              onChange={setColour}
            />
          </div>

          <CreatableSelectField
            label="7. Gear / Brake"
            value={gearBrake}
            options={attrValues('GEAR_BRAKE', DEFAULT_GEAR_BRAKES)}
            placeholder="e.g. 21 Speed / Hydraulic Disc"
            onChange={setGearBrake}
          />

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-bold text-white hover:bg-[#0c3176] cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save & Select Model'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
