import React, { useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';

export const DEFAULT_TRIP_RULES: string[] = [
  'Be respectful',
  'No alcohol',
  'Keep the group active',
];

export const TRIP_RULE_PRESETS: string[] = [
  'Be respectful',
  'No alcohol',
  'Keep the group active',
  'No smoking',
  'Be punctual',
  'Split shared costs fairly',
  'Respect local culture & environment',
  'Carry valid ID at all times',
];

/**
 * Trims whitespace, strips empty strings, and removes case-insensitive duplicates.
 */
export const normalizeTripRules = (rules: string[]): string[] => {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of rules) {
    const item = typeof raw === 'string' ? raw.trim() : '';
    if (!item) continue;
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(item);
  }
  return cleaned;
};

export interface TripRulesEditorProps {
  rules: string[];
  onChange: (nextRules: string[]) => void;
}

export const TripRulesEditor: React.FC<TripRulesEditorProps> = ({ rules, onChange }) => {
  const [newRuleInput, setNewRuleInput] = useState('');

  const handleAddCustomRule = () => {
    const trimmed = newRuleInput.trim();
    if (!trimmed) return;
    onChange(normalizeTripRules([...rules, trimmed]));
    setNewRuleInput('');
  };

  const handleTogglePreset = (preset: string) => {
    const exists = rules.some((r) => r.trim().toLowerCase() === preset.toLowerCase());
    if (exists) {
      onChange(rules.filter((r) => r.trim().toLowerCase() !== preset.toLowerCase()));
    } else {
      onChange(normalizeTripRules([...rules, preset]));
    }
  };

  return (
    <div className="space-y-3 text-left">
      {/* Quick-toggle presets */}
      <div>
        <span className="block text-[11px] font-semibold text-text-muted mb-1.5">
          Quick toggle common guidelines:
        </span>
        <div className="flex flex-wrap gap-1.5">
          {TRIP_RULE_PRESETS.map((preset) => {
            const active = rules.some((r) => r.trim().toLowerCase() === preset.toLowerCase());
            return (
              <button
                key={preset}
                type="button"
                onClick={() => handleTogglePreset(preset)}
                className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full border transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-50 text-primary border-primary/40'
                    : 'bg-white text-text-muted border-border hover:text-text'
                }`}
              >
                {active && <Check className="w-3 h-3 shrink-0" />}
                <span>{preset}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Existing editable rules list */}
      <div className="space-y-2">
        {rules.length === 0 ? (
          <p className="text-xs text-text-muted bg-white border border-dashed border-border rounded-xl p-3 text-center">
            No rules added yet. Select a guideline above or add a custom rule below.
          </p>
        ) : (
          rules.map((rule, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-emerald-50 text-primary text-[11px] font-bold flex items-center justify-center shrink-0">
                {idx + 1}
              </span>
              <input
                type="text"
                value={rule}
                onChange={(e) => {
                  const next = [...rules];
                  next[idx] = e.target.value;
                  onChange(next);
                }}
                placeholder="Enter trip rule..."
                aria-label={`Trip rule ${idx + 1}`}
                className="flex-1 min-w-0 bg-white text-xs sm:text-sm border border-border rounded-xl px-3 py-2 outline-none focus:border-primary"
              />
              <button
                type="button"
                onClick={() => onChange(rules.filter((_, i) => i !== idx))}
                aria-label={`Remove rule ${idx + 1}`}
                title="Remove rule"
                className="p-2 rounded-xl text-text-muted hover:text-red-600 hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))
        )}
      </div>

      {/* Add new custom rule row */}
      <div className="flex gap-2 pt-1">
        <input
          type="text"
          value={newRuleInput}
          onChange={(e) => setNewRuleInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAddCustomRule();
            }
          }}
          placeholder="Add a custom rule (e.g. Lights out by 11 PM)"
          aria-label="New trip rule"
          className="flex-1 min-w-0 bg-white text-xs sm:text-sm border border-border rounded-xl px-3 py-2 outline-none focus:border-primary"
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={handleAddCustomRule}
          disabled={!newRuleInput.trim()}
          icon={<Plus className="w-3.5 h-3.5" />}
          className="text-xs shrink-0"
        >
          Add Rule
        </Button>
      </div>
    </div>
  );
};
