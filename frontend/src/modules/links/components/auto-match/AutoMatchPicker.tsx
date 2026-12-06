import { useId, useMemo, useState } from 'react';

import { Icon } from '@/shared/components/ui/Icon';
import { toFaDigits } from '@/shared/utils/num';
import type { EntityId } from '@/shared/types/api';

export interface PickerOption {
  id: EntityId;
  code: string;
  title: string;
  path?: string;
  meta?: string;
}

export interface AutoMatchPickerProps {
  options: PickerOption[];
  value: EntityId | null;
  placeholder: string;
  ariaLabel: string;
  onChange: (id: EntityId) => void;
  width?: number;
}

const MAX_VISIBLE = 50;

const normalize = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ');

/** انتخاب‌گر جست‌وجومحور سبک برای فهرست‌های بزرگ WBS و CBS در صفحهٔ اتصال خودکار. */
export function AutoMatchPicker({
  options,
  value,
  placeholder,
  ariaLabel,
  onChange,
  width = 270,
}: AutoMatchPickerProps) {
  const listId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const selected = useMemo(
    () => (value ? (options.find((opt) => opt.id === value) ?? null) : null),
    [options, value],
  );

  const filtered = useMemo(() => {
    const term = normalize(query);
    if (!term) return options;
    return options.filter(
      (opt) =>
        normalize(opt.title).includes(term) ||
        opt.code.toLowerCase().includes(term) ||
        (opt.path ? normalize(opt.path).includes(term) : false),
    );
  }, [options, query]);

  const visible = useMemo(() => filtered.slice(0, MAX_VISIBLE), [filtered]);

  function choose(option: PickerOption) {
    onChange(option.id);
    setQuery('');
    setOpen(false);
  }

  return (
    <div style={{ position: 'relative', width, maxWidth: '100%' }}>
      <label className="fld sm" style={{ height: 30 }}>
        <Icon name="search" size={13} />
        <input
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label={ariaLabel}
          value={open ? query : selected ? `${selected.code} · ${selected.title}` : ''}
          placeholder={placeholder}
          onFocus={() => {
            setOpen(true);
            setActive(0);
          }}
          onBlur={() => window.setTimeout(() => setOpen(false), 140)}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActive((idx) => Math.min(idx + 1, visible.length - 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive((idx) => Math.max(idx - 1, 0));
            } else if (event.key === 'Enter' && open && visible[active]) {
              event.preventDefault();
              choose(visible[active]!);
            } else if (event.key === 'Escape') {
              setOpen(false);
            }
          }}
        />
      </label>
      {open && (
        <div
          id={listId}
          role="listbox"
          className="menu"
          style={{
            position: 'absolute',
            insetInlineStart: 0,
            top: 34,
            zIndex: 30,
            width: Math.max(width, 340),
            maxHeight: 280,
            overflowY: 'auto',
          }}
        >
          {visible.length === 0 ? (
            <span className="t-12 tx6" style={{ padding: 10, display: 'block' }}>
              موردی پیدا نشد.
            </span>
          ) : (
            <>
              {visible.map((option, index) => (
                <button
                  key={option.id}
                  type="button"
                  role="option"
                  aria-selected={index === active}
                  className="mi"
                  style={{
                    background: index === active ? 'var(--gray-100)' : undefined,
                    alignItems: 'flex-start',
                  }}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(option)}
                >
                  <span className="col g2 grow" style={{ minWidth: 0, textAlign: 'start' }}>
                    <span className="row g6" style={{ minWidth: 0 }}>
                      <span className="mono t-xs tx5" dir="ltr" style={{ flexShrink: 0 }}>
                        {option.code}
                      </span>
                      <span className="t-12 fw5 tx9 trunc">{option.title}</span>
                    </span>
                    {option.path && <span className="t-xs tx5 trunc">{option.path}</span>}
                  </span>
                  {option.meta && (
                    <span className="t-xs tx5 nowrap" style={{ flexShrink: 0 }}>
                      {option.meta}
                    </span>
                  )}
                </button>
              ))}
              {filtered.length > MAX_VISIBLE && (
                <span
                  className="t-xs tx5"
                  style={{ padding: '6px 10px', display: 'block', borderTop: '1px solid #F4F4F5' }}
                >
                  نمایش {toFaDigits(MAX_VISIBLE)} مورد اول از {toFaDigits(filtered.length)} — کد یا
                  عنوان را جست‌وجو کنید.
                </span>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
