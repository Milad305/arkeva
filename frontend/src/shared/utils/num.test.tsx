import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { MoneyInput } from '@/shared/components/ui/MoneyInput';
import { DEFAULT_DISPLAY_PREFS, setDisplayPrefs } from './displayPrefs';
import { formatRial, formatRialInput, formatRialParts, normalizeRialInput } from './num';

describe('num Rial formatters and MoneyInput', () => {
  afterEach(() => {
    cleanup();
    setDisplayPrefs(DEFAULT_DISPLAY_PREFS);
  });

  it('formats full Rial amounts with thousand separators and no billion/million scaling', () => {
    expect(formatRial('2000000')).toBe('۲٬۰۰۰٬۰۰۰ ریال');
    expect(formatRial('1200000000000')).toBe('۱٬۲۰۰٬۰۰۰٬۰۰۰٬۰۰۰ ریال');
    expect(formatRial('10000000')).toBe('۱۰٬۰۰۰٬۰۰۰ ریال');
    expect(formatRial('-50000000')).toBe('−۵۰٬۰۰۰٬۰۰۰ ریال');
    expect(formatRialParts('490000000')).toEqual({ value: '۴۹۰٬۰۰۰٬۰۰۰', unit: 'ریال' });
  });

  it('respects latin digits preference with ASCII comma separators', () => {
    setDisplayPrefs({ digits: 'latin' });
    expect(formatRial('2000000')).toBe('2,000,000 ریال');
    expect(formatRialInput('2000000')).toBe('2,000,000');
  });

  it('normalizes Persian/Arabic/grouped user input to plain ASCII integer Rial', () => {
    expect(normalizeRialInput('۲٬۰۰۰٬۰۰۰')).toBe('2000000');
    expect(normalizeRialInput('2,000,000')).toBe('2000000');
    expect(normalizeRialInput('00500')).toBe('500');
    expect(normalizeRialInput('۰')).toBe('0');
    expect(normalizeRialInput('   ')).toBeNull();
  });

  it('renders live thousand separators in MoneyInput and emits raw Rial string', () => {
    setDisplayPrefs({ digits: 'latin' });
    let latest: string | null = null;
    function Harness() {
      const [val, setVal] = useState<string | null>(null);
      return (
        <MoneyInput
          aria-label="بودجه"
          value={val}
          suffix="ریال"
          onValueChange={(next) => {
            latest = next;
            setVal(next);
          }}
        />
      );
    }

    render(<Harness />);
    const input = screen.getByLabelText('بودجه') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2000000' } });
    expect(latest).toBe('2000000');
    expect(input.value).toBe('2,000,000');
  });
});
