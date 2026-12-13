import type { ReactNode } from "react";

export function IconToday() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
      <rect x="2" y="3" width="12" height="11" rx="2.2" />
      <path d="M2 6.5h12M5.4 1.8v2.4M10.6 1.8v2.4" strokeLinecap="round" />
    </svg>
  );
}

export function IconLog() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
      <path d="M3 2.5h7.5L13.5 5.5v8H3z" strokeLinejoin="round" />
      <path d="M5.4 8.2h5.6M5.4 10.8h3.6" strokeLinecap="round" />
    </svg>
  );
}

export function IconRadar() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
      <circle cx="8" cy="8" r="6" />
      <circle cx="8" cy="8" r="3" />
      <circle cx="8" cy="8" r="0.9" fill="currentColor" stroke="none" />
      <path d="M8 8l4-4" strokeLinecap="round" />
    </svg>
  );
}

export function IconHistory() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
      <path d="M2.6 8a5.4 5.4 0 1 0 1.7-3.9" strokeLinecap="round" />
      <path d="M2.4 2.2v3h3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8 5.2V8l2 1.4" strokeLinecap="round" />
    </svg>
  );
}

export function IconCopy() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.8" />
      <path d="M10.5 5.5v-1A1.8 1.8 0 0 0 8.7 2.7H4.2A1.8 1.8 0 0 0 2.4 4.5v4.5a1.8 1.8 0 0 0 1.8 1.8h1" />
    </svg>
  );
}

export function IconCheck({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2">
      <path d="M3 8.4l3.2 3.2L13 4.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function IconAlert() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M8 2.4l6 10.8H2z" strokeLinejoin="round" />
      <path d="M8 6.4v3" strokeLinecap="round" />
      <circle cx="8" cy="11.4" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconCloud() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
      <path d="M4.6 12.2a2.8 2.8 0 0 1-.3-5.6 3.6 3.6 0 0 1 6.9-.7 2.9 2.9 0 0 1 .4 5.8z" strokeLinejoin="round" />
    </svg>
  );
}

export function IconArrow({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M3.5 8h9M9 4.5L12.5 8 9 11.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function IconPlus() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M8 3.5v9M3.5 8h9" strokeLinecap="round" />
    </svg>
  );
}

export function IconPrint() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
      <path d="M4.5 6V2.8h7V6" strokeLinejoin="round" />
      <rect x="2.4" y="6" width="11.2" height="4.6" rx="1.4" />
      <path d="M4.5 10.6v2.6h7v-2.6" strokeLinejoin="round" />
    </svg>
  );
}

export function SectionLabel({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="section-label">
      <h3>{title}</h3>
      {children}
      {note ? <span className="section-note">{note}</span> : null}
    </div>
  );
}
