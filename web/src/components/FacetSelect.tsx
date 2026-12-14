interface Option { name: string; value: string }

export default function FacetSelect({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
}) {
  const choices = [...new Map(options.filter((option) =>
    option.value && option.value !== 'all' && option.name !== '全部',
  ).map((option) => [option.value, option])).values()];
  return (
    <label className="facet-select">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} disabled={!choices.length && !value}>
        <option value="">{choices.length ? '全部' : '暂无资料'}</option>
        {value && !choices.some((option) => option.value === value) && <option value={value}>{value}</option>}
        {choices.map((option) => <option key={option.value} value={option.value}>{option.name}</option>)}
      </select>
    </label>
  );
}
