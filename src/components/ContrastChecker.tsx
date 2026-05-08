import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';

// ─── WCAG Color Math ────────────────────────────────────────────────────────

/** Parse any valid hex color (#RGB, #RRGGBB, RRGGBB) to [r, g, b] 0-255 */
function hexToRgb(hex: string): [number, number, number] | null {
  let h = hex.replace(/^#/, '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  if (h.length !== 6 || !/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [clamp(r), clamp(g), clamp(b)].map((c) => c.toString(16).padStart(2, '0')).join('');
}

/** WCAG 2.1 relative luminance */
function relativeLuminance(r: number, g: number, b: number): number {
  const [rs, gs, bs] = [r / 255, g / 255, b / 255].map((c) =>
    c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  );
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

/** WCAG contrast ratio between two RGB colors */
function contrastRatio(fg: [number, number, number], bg: [number, number, number]): number {
  const l1 = relativeLuminance(...fg);
  const l2 = relativeLuminance(...bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

// ─── HSL Helpers (for suggestions) ──────────────────────────────────────────

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h * 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h /= 360;
  if (s === 0) { const v = Math.round(l * 255); return [v, v, v]; }
  const hue2rgb = (p: number, q: number, t: number) => {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

// ─── Suggestion Engine ──────────────────────────────────────────────────────

interface Suggestion {
  fg: string;
  bg: string;
  ratio: number;
  label: string;
}

function findAccessibleAlternatives(
  fgHex: string,
  bgHex: string,
  targetRatio: number
): Suggestion[] {
  const fgRgb = hexToRgb(fgHex);
  const bgRgb = hexToRgb(bgHex);
  if (!fgRgb || !bgRgb) return [];

  const results: Suggestion[] = [];

  // Strategy 1: Adjust foreground lightness
  const [fgH, fgS, fgL] = rgbToHsl(...fgRgb);
  for (let delta = 0.01; delta <= 0.8; delta += 0.01) {
    // Try darker
    const darkerL = Math.max(0, fgL - delta);
    const darkerRgb = hslToRgb(fgH, fgS, darkerL);
    const darkerHex = rgbToHex(...darkerRgb);
    const darkerRatio = contrastRatio(darkerRgb, bgRgb);
    if (darkerRatio >= targetRatio) {
      results.push({ fg: darkerHex, bg: bgHex, ratio: darkerRatio, label: 'Darken text' });
      break;
    }
  }

  for (let delta = 0.01; delta <= 0.8; delta += 0.01) {
    // Try lighter
    const lighterL = Math.min(1, fgL + delta);
    const lighterRgb = hslToRgb(fgH, fgS, lighterL);
    const lighterHex = rgbToHex(...lighterRgb);
    const lighterRatio = contrastRatio(lighterRgb, bgRgb);
    if (lighterRatio >= targetRatio) {
      results.push({ fg: lighterHex, bg: bgHex, ratio: lighterRatio, label: 'Lighten text' });
      break;
    }
  }

  // Strategy 2: Adjust background lightness
  const [bgH, bgS, bgL] = rgbToHsl(...bgRgb);
  for (let delta = 0.01; delta <= 0.8; delta += 0.01) {
    const darkerL = Math.max(0, bgL - delta);
    const darkerRgb = hslToRgb(bgH, bgS, darkerL);
    const darkerHex = rgbToHex(...darkerRgb);
    const darkerRatio = contrastRatio(fgRgb, darkerRgb);
    if (darkerRatio >= targetRatio) {
      results.push({ fg: fgHex, bg: darkerHex, ratio: darkerRatio, label: 'Darken background' });
      break;
    }
  }

  for (let delta = 0.01; delta <= 0.8; delta += 0.01) {
    const lighterL = Math.min(1, bgL + delta);
    const lighterRgb = hslToRgb(bgH, bgS, lighterL);
    const lighterHex = rgbToHex(...lighterRgb);
    const lighterRatio = contrastRatio(fgRgb, lighterRgb);
    if (lighterRatio >= targetRatio) {
      results.push({ fg: fgHex, bg: lighterHex, ratio: lighterRatio, label: 'Lighten background' });
      break;
    }
  }

  return results;
}

// ─── URL State ──────────────────────────────────────────────────────────────

function getColorsFromURL(): { fg: string; bg: string } | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const fg = params.get('fg');
  const bg = params.get('bg');
  if (fg && bg && hexToRgb(fg) && hexToRgb(bg)) {
    return { fg: '#' + fg.replace(/^#/, ''), bg: '#' + bg.replace(/^#/, '') };
  }
  return null;
}

function setColorsInURL(fg: string, bg: string) {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams();
  params.set('fg', fg.replace(/^#/, ''));
  params.set('bg', bg.replace(/^#/, ''));
  const newUrl = `${window.location.pathname}?${params.toString()}`;
  window.history.replaceState(null, '', newUrl);
}

// ─── Clipboard ──────────────────────────────────────────────────────────────

function copyToClipboard(text: string): Promise<boolean> {
  return navigator.clipboard.writeText(text).then(() => true).catch(() => false);
}

// ─── Sub-Components ─────────────────────────────────────────────────────────

interface ColorInputProps {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}

function ColorInput({ label, value, onChange }: ColorInputProps) {
  const [textValue, setTextValue] = useState(value);
  const [isFocused, setIsFocused] = useState(false);
  const pickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isFocused) {
      setTextValue(value);
    }
  }, [value, isFocused]);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let val = e.target.value;
    setTextValue(val);
    if (!val.startsWith('#')) val = '#' + val;
    if (hexToRgb(val)) {
      onChange(val.toLowerCase());
    }
  };

  const handlePickerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const hex = e.target.value.toLowerCase();
    onChange(hex);
    setTextValue(hex);
  };

  const handleBlur = () => {
    setIsFocused(false);
    let val = textValue;
    if (!val.startsWith('#')) val = '#' + val;
    if (hexToRgb(val)) {
      onChange(val.toLowerCase());
      setTextValue(val.toLowerCase());
    } else {
      setTextValue(value);
    }
  };

  const validColor = hexToRgb(value);
  const displayColor = validColor ? value : '#000000';

  return (
    <div className="flex flex-col gap-2">
      <label className="text-[13px] font-medium text-neutral-400">{label}</label>
      <div className="flex items-stretch gap-2">
        {/* Color swatch / native picker trigger */}
        <button
          type="button"
          onClick={() => pickerRef.current?.click()}
          className="group relative h-12 w-12 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-neutral-700 transition hover:border-neutral-500"
          style={{ backgroundColor: displayColor }}
          aria-label={`Pick ${label.toLowerCase()}`}
        >
          <input
            ref={pickerRef}
            type="color"
            value={displayColor}
            onChange={handlePickerChange}
            className="absolute inset-0 cursor-pointer opacity-0"
            tabIndex={-1}
          />
          <div className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/30 group-hover:opacity-100">
            <svg className="h-4 w-4 text-white" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L6.832 19.82a4.5 4.5 0 0 1-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 0 1 1.13-1.897L16.863 4.487Zm0 0L19.5 7.125" />
            </svg>
          </div>
        </button>

        {/* Text input */}
        <input
          type="text"
          value={textValue}
          onChange={handleTextChange}
          onFocus={() => setIsFocused(true)}
          onBlur={handleBlur}
          spellCheck={false}
          className="h-12 w-full min-w-0 rounded-lg border border-neutral-700 bg-neutral-900 px-3 font-mono text-sm text-white transition placeholder:text-neutral-600 focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500/50"
          placeholder="#000000"
        />
      </div>
    </div>
  );
}

interface BadgeProps {
  pass: boolean;
  label: string;
  sublabel: string;
  threshold: string;
}

function WcagBadge({ pass, label, sublabel, threshold }: BadgeProps) {
  return (
    <div
      className={`flex items-center gap-3 rounded-xl border px-4 py-3 transition-colors ${
        pass
          ? 'border-green-500/30 bg-green-500/[0.08]'
          : 'border-red-500/30 bg-red-500/[0.08]'
      }`}
    >
      <div
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
          pass ? 'bg-green-500 text-white' : 'bg-red-500 text-white'
        }`}
      >
        {pass ? (
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
          </svg>
        ) : (
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
          </svg>
        )}
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-white">{label}</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
              pass ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'
            }`}
          >
            {pass ? 'Pass' : 'Fail'}
          </span>
        </div>
        <p className="mt-0.5 text-[12px] text-neutral-500">
          {sublabel} &middot; {threshold}
        </p>
      </div>
    </div>
  );
}

function SuggestionCard({ suggestion, onApply }: { suggestion: Suggestion; onApply: () => void }) {
  const fgRgb = hexToRgb(suggestion.fg);
  const bgRgb = hexToRgb(suggestion.bg);
  if (!fgRgb || !bgRgb) return null;

  return (
    <button
      type="button"
      onClick={onApply}
      className="group flex w-full items-center gap-3 rounded-xl border border-neutral-800 bg-neutral-900/50 p-3 text-left transition hover:border-violet-500/40 hover:bg-neutral-900"
    >
      {/* Preview swatch */}
      <div
        className="flex h-10 w-16 shrink-0 items-center justify-center rounded-lg text-xs font-bold"
        style={{ backgroundColor: suggestion.bg, color: suggestion.fg }}
      >
        Aa
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-medium text-white">{suggestion.label}</span>
          <span className="rounded-full bg-green-500/15 px-1.5 py-0.5 text-[10px] font-bold text-green-400">
            {suggestion.ratio.toFixed(2)}:1
          </span>
        </div>
        <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] text-neutral-500">
          <span>{suggestion.fg}</span>
          <span className="text-neutral-700">/</span>
          <span>{suggestion.bg}</span>
        </div>
      </div>
      <span className="text-[11px] font-medium text-violet-400 opacity-0 transition group-hover:opacity-100">
        Apply
      </span>
    </button>
  );
}

// ─── Main Component ─────────────────────────────────────────────────────────

const DEFAULT_FG = '#8b5cf6';
const DEFAULT_BG = '#0a0a0a';

export default function ContrastChecker() {
  const [fg, setFg] = useState(DEFAULT_FG);
  const [bg, setBg] = useState(DEFAULT_BG);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Read from URL on mount
  useEffect(() => {
    const fromUrl = getColorsFromURL();
    if (fromUrl) {
      setFg(fromUrl.fg);
      setBg(fromUrl.bg);
    }
  }, []);

  // Sync to URL on change
  useEffect(() => {
    setColorsInURL(fg, bg);
  }, [fg, bg]);

  const fgRgb = useMemo(() => hexToRgb(fg), [fg]);
  const bgRgb = useMemo(() => hexToRgb(bg), [bg]);

  const ratio = useMemo(() => {
    if (!fgRgb || !bgRgb) return 1;
    return contrastRatio(fgRgb, bgRgb);
  }, [fgRgb, bgRgb]);

  // WCAG thresholds
  const passAA_normal = ratio >= 4.5;
  const passAA_large = ratio >= 3;
  const passAAA_normal = ratio >= 7;
  const passAAA_large = ratio >= 4.5;

  // Suggestions (only if failing AA normal)
  const suggestions = useMemo(() => {
    if (passAA_normal) return [];
    return findAccessibleAlternatives(fg, bg, 4.5);
  }, [fg, bg, passAA_normal]);

  const handleSwap = useCallback(() => {
    setFg(bg);
    setBg(fg);
  }, [fg, bg]);

  const handleApplySuggestion = useCallback((s: Suggestion) => {
    setFg(s.fg);
    setBg(s.bg);
  }, []);

  const handleShareUrl = useCallback(async () => {
    const url = window.location.href;
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    }
  }, []);

  const ratioDisplay = ratio.toFixed(2) + ':1';

  // Score label
  let scoreLabel: string;
  let scoreLabelColor: string;
  if (ratio >= 7) {
    scoreLabel = 'Excellent';
    scoreLabelColor = 'text-green-400';
  } else if (ratio >= 4.5) {
    scoreLabel = 'Good';
    scoreLabelColor = 'text-green-400';
  } else if (ratio >= 3) {
    scoreLabel = 'Acceptable for large text';
    scoreLabelColor = 'text-yellow-400';
  } else {
    scoreLabel = 'Poor contrast';
    scoreLabelColor = 'text-red-400';
  }

  const fgDisplay = fgRgb ? fg : '#000000';
  const bgDisplay = bgRgb ? bg : '#000000';

  return (
    <div className="flex flex-col gap-8">
      {/* ── Top Bar: Color Inputs + Swap ─────────────────────────────── */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:gap-3">
        <div className="flex-1">
          <ColorInput label="Text Color" value={fg} onChange={setFg} />
        </div>

        {/* Swap button */}
        <button
          type="button"
          onClick={handleSwap}
          className="flex h-12 w-12 shrink-0 items-center justify-center self-end rounded-lg border border-neutral-700 bg-neutral-900 text-neutral-400 transition hover:border-violet-500/50 hover:bg-neutral-800 hover:text-white"
          aria-label="Swap foreground and background colors"
          title="Swap colors"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21 3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
          </svg>
        </button>

        <div className="flex-1">
          <ColorInput label="Background Color" value={bg} onChange={setBg} />
        </div>
      </div>

      {/* ── Main Content Grid ────────────────────────────────────────── */}
      <div className="grid gap-6 md:grid-cols-2">
        {/* Left: Ratio + Badges */}
        <div className="flex flex-col gap-5">
          {/* Ratio Display */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/50 p-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[13px] font-medium text-neutral-500">Contrast Ratio</p>
                <p className="mt-1 font-mono text-5xl font-bold tracking-tight text-white">
                  {ratioDisplay}
                </p>
                <p className={`mt-2 text-sm font-medium ${scoreLabelColor}`}>{scoreLabel}</p>
              </div>

              {/* Circular gauge */}
              <div className="relative h-24 w-24 shrink-0">
                <svg className="h-full w-full -rotate-90" viewBox="0 0 100 100">
                  <circle cx="50" cy="50" r="42" fill="none" stroke="currentColor" strokeWidth="6" className="text-neutral-800" />
                  <circle
                    cx="50"
                    cy="50"
                    r="42"
                    fill="none"
                    strokeWidth="6"
                    strokeLinecap="round"
                    className={ratio >= 7 ? 'text-green-500' : ratio >= 4.5 ? 'text-green-500' : ratio >= 3 ? 'text-yellow-500' : 'text-red-500'}
                    stroke="currentColor"
                    strokeDasharray={`${Math.min(ratio / 21, 1) * 264} 264`}
                    style={{ transition: 'stroke-dasharray 0.4s ease' }}
                  />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="font-mono text-lg font-bold text-white">{ratio.toFixed(1)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* WCAG Badges */}
          <div className="grid grid-cols-1 gap-3 xs:grid-cols-2">
            <WcagBadge pass={passAA_normal} label="AA" sublabel="Normal text" threshold="\u2265 4.5:1" />
            <WcagBadge pass={passAA_large} label="AA" sublabel="Large text" threshold="\u2265 3:1" />
            <WcagBadge pass={passAAA_normal} label="AAA" sublabel="Normal text" threshold="\u2265 7:1" />
            <WcagBadge pass={passAAA_large} label="AAA" sublabel="Large text" threshold="\u2265 4.5:1" />
          </div>

          {/* Share URL */}
          <button
            type="button"
            onClick={handleShareUrl}
            className="flex items-center justify-center gap-2 rounded-xl border border-neutral-800 bg-neutral-900/50 px-4 py-3 text-sm font-medium text-neutral-400 transition hover:border-violet-500/40 hover:text-white"
          >
            {copiedUrl ? (
              <>
                <svg className="h-4 w-4 text-green-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                </svg>
                <span className="text-green-400">Link copied!</span>
              </>
            ) : (
              <>
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244" />
                </svg>
                Share this combination
              </>
            )}
          </button>
        </div>

        {/* Right: Text Preview */}
        <div className="flex flex-col gap-5">
          {/* Main preview */}
          <div
            className="flex flex-col gap-5 rounded-2xl border border-neutral-800 p-6 transition-colors duration-300"
            style={{ backgroundColor: bgDisplay }}
          >
            <p className="text-[13px] font-medium text-neutral-500">Live Preview</p>

            <div className="flex flex-col gap-4" style={{ color: fgDisplay }}>
              <p className="text-3xl font-bold leading-tight sm:text-4xl">
                The quick brown fox jumps over the lazy dog
              </p>
              <p className="text-lg font-medium leading-relaxed">
                Good contrast is crucial for readability. WCAG 2.1 defines minimum ratios to ensure content is
                perceivable by people with moderately low vision.
              </p>
              <p className="text-sm leading-relaxed">
                This is body text at 14px. The Web Content Accessibility Guidelines (WCAG) require a contrast
                ratio of at least 4.5:1 for normal text and 3:1 for large text (18px+ or 14px+ bold) to meet
                Level AA. Level AAA requires 7:1 for normal text and 4.5:1 for large text.
              </p>
              <p className="text-xs">
                Small text at 12px &mdash; if this is hard to read, your contrast ratio is too low.
              </p>
            </div>

            {/* UI element samples */}
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                className="rounded-lg px-4 py-2 text-sm font-semibold transition"
                style={{ backgroundColor: fgDisplay, color: bgDisplay }}
              >
                Button
              </button>
              <span
                className="rounded-lg border-2 px-4 py-2 text-sm font-semibold"
                style={{ borderColor: fgDisplay, color: fgDisplay }}
              >
                Outline
              </span>
              <span
                className="text-sm underline decoration-2 underline-offset-4"
                style={{ color: fgDisplay, textDecorationColor: fgDisplay }}
              >
                Link style
              </span>
            </div>
          </div>

          {/* Color details */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">Text</p>
              <div className="mt-2 flex items-center gap-2">
                <div className="h-5 w-5 rounded border border-neutral-700" style={{ backgroundColor: fgDisplay }} />
                <span className="font-mono text-sm text-white">{fg.toUpperCase()}</span>
              </div>
              {fgRgb && (
                <p className="mt-1 font-mono text-[11px] text-neutral-600">
                  rgb({fgRgb[0]}, {fgRgb[1]}, {fgRgb[2]})
                </p>
              )}
            </div>
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">Background</p>
              <div className="mt-2 flex items-center gap-2">
                <div className="h-5 w-5 rounded border border-neutral-700" style={{ backgroundColor: bgDisplay }} />
                <span className="font-mono text-sm text-white">{bg.toUpperCase()}</span>
              </div>
              {bgRgb && (
                <p className="mt-1 font-mono text-[11px] text-neutral-600">
                  rgb({bgRgb[0]}, {bgRgb[1]}, {bgRgb[2]})
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Suggestions (only when failing) ──────────────────────────── */}
      {suggestions.length > 0 && (
        <div className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold text-white">Suggested Fixes</h2>
            <p className="mt-1 text-[13px] text-neutral-500">
              These alternatives meet WCAG AA (4.5:1) while staying close to your chosen colors.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {suggestions.map((s, i) => (
              <SuggestionCard
                key={i}
                suggestion={s}
                onApply={() => handleApplySuggestion(s)}
              />
            ))}
          </div>
        </div>
      )}

      {/* ── Educational Reference ────────────────────────────────────── */}
      <div className="rounded-2xl border border-neutral-800 bg-neutral-900/30 p-6">
        <h2 className="text-lg font-semibold text-white">WCAG 2.1 Contrast Requirements</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-800 text-[12px] font-medium uppercase tracking-wider text-neutral-500">
                <th className="pb-3 pr-4">Level</th>
                <th className="pb-3 pr-4">Normal Text</th>
                <th className="pb-3 pr-4">Large Text</th>
                <th className="pb-3">Definition</th>
              </tr>
            </thead>
            <tbody className="text-neutral-300">
              <tr className="border-b border-neutral-800/50">
                <td className="py-3 pr-4 font-semibold text-white">AA</td>
                <td className="py-3 pr-4 font-mono">&ge; 4.5:1</td>
                <td className="py-3 pr-4 font-mono">&ge; 3:1</td>
                <td className="py-3 text-neutral-500">Minimum level required by most regulations</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-semibold text-white">AAA</td>
                <td className="py-3 pr-4 font-mono">&ge; 7:1</td>
                <td className="py-3 pr-4 font-mono">&ge; 4.5:1</td>
                <td className="py-3 text-neutral-500">Enhanced level for optimal accessibility</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-[12px] leading-relaxed text-neutral-600">
          <strong className="text-neutral-500">Large text</strong> is defined as 18px (14pt) and above, or 14px (10.5pt) and above when bold.
          Contrast ratios are calculated using the WCAG 2.1 relative luminance formula per{' '}
          <a
            href="https://www.w3.org/TR/WCAG21/#contrast-minimum"
            target="_blank"
            rel="noopener noreferrer"
            className="text-violet-400 underline decoration-violet-400/30 transition hover:text-violet-300 hover:decoration-violet-300/50"
          >
            Success Criterion 1.4.3
          </a>
          .
        </p>
      </div>
    </div>
  );
}
