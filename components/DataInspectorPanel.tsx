'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  LoadedProteinBundle,
  ProteinFeature,
  FeatureCategory,
} from '@/lib/biolab-api';
import {
  ExternalLink,
  Crosshair,
  AlertTriangle,
  Info,
  Sparkles,
} from 'lucide-react';

interface DataInspectorPanelProps {
  protein: LoadedProteinBundle | null;
  onSelectFeature: (
    startResidue: number,
    endResidue: number,
    label: string,
    autoExplain?: boolean
  ) => void;
  activeRange: { start: number; end: number } | null;
}

export default function DataInspectorPanel({
  protein,
  onSelectFeature,
  activeRange,
}: DataInspectorPanelProps) {
  const [activeTab, setActiveTab] = useState<'confidence' | 'features' | 'sequence'>('features');
  const [featureFilter, setFeatureFilter] = useState<'ALL' | FeatureCategory>('ALL');
  const paeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [paeHover, setPaeHover] = useState<{
    resX: number;
    resY: number;
    errorA: number;
  } | null>(null);

  // Draw 2D PAE Matrix on HTML5 Canvas whenever protein.paeMatrix or activeTab changes
  useEffect(() => {
    if (activeTab !== 'confidence' || !protein?.paeMatrix || !paeCanvasRef.current) {
      return;
    }
    const canvas = paeCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { gridSize, grid } = protein.paeMatrix;
    const width = canvas.width;
    const height = canvas.height;
    const cellW = width / gridSize;
    const cellH = height / gridSize;

    ctx.clearRect(0, 0, width, height);

    for (let r = 0; r < gridSize; r++) {
      for (let c = 0; c < gridSize; c++) {
        const val = grid[r][c]; // 0 to 30+ Angstroms
        // AlphaFold canonical PAE green color ramp: 0 Å = #004D40 / #047857 (deep emerald), 15 Å = #6EE7B7, 30 Å = #F8FAFC
        const norm = Math.min(1, Math.max(0, val / 30));
        // Interpolate between deep emerald (4, 120, 87) and crisp white (248, 250, 252)
        const red = Math.round(4 + norm * (248 - 4));
        const green = Math.round(120 + norm * (250 - 120));
        const blue = Math.round(87 + norm * (252 - 87));

        ctx.fillStyle = `rgb(${red}, ${green}, ${blue})`;
        ctx.fillRect(
          Math.floor(c * cellW),
          Math.floor(r * cellH),
          Math.ceil(cellW),
          Math.ceil(cellH)
        );
      }
    }

    // Highlight active residue range box on PAE matrix if selected
    if (activeRange && protein.length > 0) {
      const x1 = ((activeRange.start - 1) / protein.length) * width;
      const x2 = (activeRange.end / protein.length) * width;
      const boxSize = Math.max(6, x2 - x1);
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 2;
      ctx.strokeRect(x1, x1, boxSize, boxSize);
    }
  }, [activeTab, protein, activeRange]);

  if (!protein) {
    return (
      <div className="h-full bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-center items-center text-center">
        <p className="text-sm font-medium text-slate-600">
          Kein Protein geladen. Wähle oben ein Beispiel-Molekül oder frage Aura.
        </p>
      </div>
    );
  }

  const filteredFeatures: ProteinFeature[] =
    featureFilter === 'ALL'
      ? protein.features
      : protein.features.filter((f) => f.category === featureFilter);

  const countActiveSites = protein.features.filter(
    (f) => f.category === 'Active site'
  ).length;
  const countBindingSites = protein.features.filter(
    (f) => f.category === 'Binding site'
  ).length;
  const countDomains = protein.features.filter(
    (f) => f.category === 'Domain'
  ).length;

  return (
    <aside className="flex flex-col h-full bg-white rounded-xl border border-slate-200 overflow-hidden">
      {/* Protein Metadata Header */}
      <div className="p-4 border-b border-slate-200 bg-slate-50/50">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono text-slate-500">
              <span className="font-semibold text-blue-700">
                {protein.accession}
              </span>
              <span aria-hidden="true">·</span>
              <span>{protein.geneName}</span>
              <span aria-hidden="true">·</span>
              <span className="italic">{protein.organism}</span>
            </div>
            <h2 className="text-base font-bold text-slate-900 mt-0.5 leading-snug">
              {protein.proteinName}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={`https://www.uniprot.org/uniprotkb/${protein.accession}/entry`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-blue-600 transition-colors whitespace-nowrap"
              title="Offizieller UniProtKB-Eintrag"
            >
              <span>UniProt</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <span className="text-slate-300" aria-hidden="true">
              /
            </span>
            <a
              href={`https://alphafold.ebi.ac.uk/entry/${protein.accession}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-blue-600 transition-colors whitespace-nowrap"
              title="Offizieller AlphaFold DB Eintrag"
            >
              <span>AlphaFold</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        {/* Key Quantitative Readout Row (Tabular Numerals) */}
        <div className="grid grid-cols-3 gap-3 mt-3 pt-3 border-t border-slate-200/80">
          <div>
            <div className="text-[11px] text-slate-500">Sequenzlänge</div>
            <div className="text-sm font-mono font-semibold text-slate-900 tabular-nums">
              {protein.length}{' '}
              <span className="text-[11px] font-normal text-slate-500">AS</span>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Molekülmasse</div>
            <div className="text-sm font-mono font-semibold text-slate-900 tabular-nums">
              {(protein.massDa / 1000).toFixed(1)}{' '}
              <span className="text-[11px] font-normal text-slate-500">
                kDa
              </span>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Ø pLDDT-Score</div>
            <div className="text-sm font-mono font-semibold text-blue-700 tabular-nums">
              {protein.alphafold.meanPlddt.toFixed(1)}{' '}
              <span className="text-[11px] font-normal text-slate-500">
                / 100
              </span>
            </div>
          </div>
        </div>

        {/* Provenance Line (Zero-Pill Unboxed Text) */}
        <div className="mt-2.5 text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
          <span>Struktur: Vorhergesagt durch AlphaFold v6</span>
          <span aria-hidden="true">·</span>
          <span>Features: Kuratiert in UniProtKB (CC BY 4.0)</span>
        </div>
      </div>

      {/* Segmented Navigation Tabs */}
      <div className="px-4 pt-3 pb-2 border-b border-slate-200 bg-white">
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('features')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'features'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Zentren ({protein.features.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('confidence')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'confidence'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            pLDDT & PAE
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sequence')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'sequence'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Sequenz ({protein.length})
          </button>
        </div>
      </div>

      {/* Tab Content Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* TAB 1: UNIPROT FUNCTIONAL CENTERS (ACTIVE SITES, BINDING POCKETS, DOMAINS) */}
        {activeTab === 'features' && (
          <div className="space-y-3">
            {/* Function summary */}
            <div className="text-xs text-slate-600 leading-relaxed bg-slate-50 p-3 rounded-lg border border-slate-200/80">
              <div className="font-semibold text-slate-900 mb-1">
                Biochemische Funktion (UniProtKB)
              </div>
              <p className="line-clamp-3" title={protein.functionSummary}>
                {protein.functionSummary}
              </p>
              {protein.catalyticActivity.length > 0 && (
                <div className="mt-2 pt-2 border-t border-slate-200/70 font-mono text-[11px] text-emerald-800">
                  Katalyse: {protein.catalyticActivity[0]}
                </div>
              )}
            </div>

            {/* Category Filter Controls */}
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setFeatureFilter('ALL')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  featureFilter === 'ALL'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Alle ({protein.features.length})
              </button>
              <button
                type="button"
                onClick={() => setFeatureFilter('Active site')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  featureFilter === 'Active site'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Aktive Zentren ({countActiveSites})
              </button>
              <button
                type="button"
                onClick={() => setFeatureFilter('Binding site')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  featureFilter === 'Binding site'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Bindungstaschen ({countBindingSites})
              </button>
              <button
                type="button"
                onClick={() => setFeatureFilter('Domain')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  featureFilter === 'Domain'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Domänen ({countDomains})
              </button>
            </div>

            {/* Quick Action if multiple active sites exist */}
            {countActiveSites > 0 && (
              <button
                type="button"
                onClick={() => {
                  const activeSites = protein.features.filter(
                    (f) => f.category === 'Active site'
                  );
                  const minStart = Math.min(...activeSites.map((a) => a.start));
                  const maxEnd = Math.max(...activeSites.map((a) => a.end));
                  const label = `Katalytisches Zentrum (${activeSites
                    .map((a) => a.residuesText)
                    .join(' & ')})`;
                  onSelectFeature(minStart, maxEnd, label, true);
                }}
                className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 bg-emerald-50 hover:bg-emerald-100/80 border border-emerald-200 rounded-lg text-left transition-colors group"
              >
                <div>
                  <div className="text-xs font-semibold text-emerald-950">
                    Gesamtes aktives Zentrum im 3D-Modell anfokusieren
                  </div>
                  <div className="text-[11px] text-emerald-700 font-mono">
                    Kameraflug + synchrone biochemische Aura-Erklärung starten
                  </div>
                </div>
                <Sparkles className="w-4 h-4 text-emerald-600 shrink-0 group-hover:scale-110 transition-transform" />
              </button>
            )}

            {/* Feature List */}
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
              {filteredFeatures.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 text-center">
                  Keine Einträge in dieser Filterkategorie vorhanden.
                </div>
              ) : (
                filteredFeatures.map((ft) => {
                  const isSelected =
                    activeRange &&
                    activeRange.start === ft.start &&
                    activeRange.end === ft.end;

                  return (
                    <div
                      key={ft.id}
                      className={`p-3 transition-colors ${
                        isSelected
                          ? 'bg-blue-50/70'
                          : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500">
                            <span
                              className={
                                ft.category === 'Active site'
                                  ? 'text-emerald-700 font-semibold'
                                  : ft.category === 'Binding site'
                                    ? 'text-blue-700 font-semibold'
                                    : 'text-slate-700 font-medium'
                              }
                            >
                              {ft.category}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums font-semibold text-slate-900">
                              AS{' '}
                              {ft.start === ft.end
                                ? ft.start
                                : `${ft.start}–${ft.end}`}
                            </span>
                            {ft.residuesText && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{ft.residuesText}</span>
                              </>
                            )}
                          </div>
                          <div className="text-xs font-medium text-slate-900 mt-0.5">
                            {ft.description}
                          </div>
                          {ft.ligand && (
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Cofaktor / Ligand: {ft.ligand}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              onSelectFeature(
                                ft.start,
                                ft.end,
                                `${ft.category}: ${ft.description}`,
                                false
                              )
                            }
                            title="Kamera zu diesen Aminosäuren fliegen"
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-blue-600 hover:text-white rounded transition-colors whitespace-nowrap"
                          >
                            <Crosshair className="w-3 h-3" />
                            <span>3D-Flug</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onSelectFeature(
                                ft.start,
                                ft.end,
                                `${ft.category}: ${ft.description}`,
                                true
                              )
                            }
                            title="Kameraflug + Aura-Erklärung"
                            className="px-2 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-600 hover:text-white rounded transition-colors whitespace-nowrap"
                          >
                            Erklären
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 2: ALPHAFOLD pLDDT CONFIDENCE & PAE MATRIX */}
        {activeTab === 'confidence' && (
          <div className="space-y-4">
            {/* Isoform / Fragment Warning if applicable */}
            {protein.alphafold.isFragmentOrIsoformWarning && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>{protein.alphafold.isFragmentOrIsoformWarning}</div>
              </div>
            )}

            {/* Explicit Disorder Warning if applicable */}
            {protein.alphafold.disorderWarning && (
              <div className="p-3 rounded-lg bg-orange-50 border border-orange-200 text-xs text-orange-950 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">
                    Warnung zu intrinsischer Unordnung (IDPR):{' '}
                  </span>
                  {protein.alphafold.disorderWarning}
                </div>
              </div>
            )}

            {/* Synthesized Structural Conclusion */}
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
              <div className="font-semibold text-slate-900 mb-1 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-blue-600" />
                <span>Synthese: pLDDT & PAE-Strukturanalyse</span>
              </div>
              <p>{protein.alphafold.structuralSynthesis}</p>
            </div>

            {/* 4-Band pLDDT Distribution Breakdown */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">
                  pLDDT-Konfidenzverteilung
                </span>
                <span className="font-mono text-slate-500">
                  Ø {protein.alphafold.meanPlddt.toFixed(1)}
                </span>
              </div>

              <div className="w-full h-3 rounded-md overflow-hidden flex bg-slate-100 border border-slate-200">
                <div
                  style={{
                    width: `${(protein.alphafold.fractionVeryHigh * 100).toFixed(1)}%`,
                  }}
                  className="bg-[#0053D6]"
                  title="Sehr hoch (>90)"
                />
                <div
                  style={{
                    width: `${(protein.alphafold.fractionConfident * 100).toFixed(1)}%`,
                  }}
                  className="bg-[#65CBF3]"
                  title="Sicher (70–90)"
                />
                <div
                  style={{
                    width: `${(protein.alphafold.fractionLow * 100).toFixed(1)}%`,
                  }}
                  className="bg-[#FFDB13]"
                  title="Niedrig (50–70)"
                />
                <div
                  style={{
                    width: `${(protein.alphafold.fractionVeryLow * 100).toFixed(1)}%`,
                  }}
                  className="bg-[#FF7D45]"
                  title="Sehr niedrig (<50)"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs font-mono pt-1">
                <div className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200/70">
                  <span className="flex items-center gap-1.5 text-slate-700">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#0053D6]" />
                    &gt;90 Sehr hoch
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {(protein.alphafold.fractionVeryHigh * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200/70">
                  <span className="flex items-center gap-1.5 text-slate-700">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#65CBF3]" />
                    70–90 Sicher
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {(protein.alphafold.fractionConfident * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200/70">
                  <span className="flex items-center gap-1.5 text-slate-700">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#FFDB13]" />
                    50–70 Niedrig
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {(protein.alphafold.fractionLow * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200/70">
                  <span className="flex items-center gap-1.5 text-slate-700">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#FF7D45]" />
                    &lt;50 Ungeordnet
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {(protein.alphafold.fractionVeryLow * 100).toFixed(1)}%
                  </span>
                </div>
              </div>
            </div>

            {/* Interactive 2D PAE Matrix Heatmap */}
            <div className="space-y-2 pt-2 border-t border-slate-200">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900">
                    Predicted Aligned Error (PAE) Matrix
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Positionsfehler in Ångström (Klick fokussiert Domäne in 3D)
                  </p>
                </div>
                {paeHover && (
                  <span className="text-[11px] font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 tabular-nums">
                    AS {paeHover.resX} / {paeHover.resY}:{' '}
                    {paeHover.errorA.toFixed(1)} Å
                  </span>
                )}
              </div>

              {protein.paeMatrix ? (
                <div className="flex flex-col items-center">
                  <div className="relative border border-slate-300 rounded-lg overflow-hidden bg-white shadow-2xs">
                    <canvas
                      ref={paeCanvasRef}
                      width={240}
                      height={240}
                      className="cursor-crosshair block"
                      onMouseMove={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const relX = Math.max(
                          0,
                          Math.min(1, (e.clientX - rect.left) / rect.width)
                        );
                        const relY = Math.max(
                          0,
                          Math.min(1, (e.clientY - rect.top) / rect.height)
                        );
                        const pm = protein.paeMatrix!;
                        const gX = Math.min(
                          pm.gridSize - 1,
                          Math.floor(relX * pm.gridSize)
                        );
                        const gY = Math.min(
                          pm.gridSize - 1,
                          Math.floor(relY * pm.gridSize)
                        );
                        const resX = Math.max(
                          1,
                          Math.round(relX * protein.length)
                        );
                        const resY = Math.max(
                          1,
                          Math.round(relY * protein.length)
                        );
                        setPaeHover({
                          resX,
                          resY,
                          errorA: pm.grid[gY]?.[gX] ?? 0,
                        });
                      }}
                      onMouseLeave={() => setPaeHover(null)}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const relX = Math.max(
                          0,
                          Math.min(1, (e.clientX - rect.left) / rect.width)
                        );
                        const centerRes = Math.max(
                          1,
                          Math.round(relX * protein.length)
                        );
                        const spanStart = Math.max(1, centerRes - 8);
                        const spanEnd = Math.min(protein.length, centerRes + 8);
                        onSelectFeature(
                          spanStart,
                          spanEnd,
                          `PAE-Domänensegment AS ${spanStart}–${spanEnd}`,
                          false
                        );
                      }}
                    />
                  </div>

                  {/* PAE Scale Legend */}
                  <div className="w-full max-w-[240px] mt-2 flex items-center justify-between text-[10px] font-mono text-slate-500">
                    <span>0 Å (Starr)</span>
                    <div className="flex-1 mx-2 h-2 rounded-xs bg-gradient-to-r from-[#047857] via-[#6EE7B7] to-[#F8FAFC] border border-slate-200" />
                    <span>30 Å (Flexibel)</span>
                  </div>
                </div>
              ) : (
                <div className="p-4 text-xs text-slate-500 bg-slate-50 rounded-lg border border-slate-200 text-center">
                  Keine PAE-Matrix für diesen Eintrag verfügbar.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: INTERACTIVE 1D SEQUENCE INSPECTOR */}
        {activeTab === 'sequence' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>
                Klicke auf eine Aminosäure für den direkten 3D-Kameraflug:
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                1–{protein.length}
              </span>
            </div>

            <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 font-mono text-xs leading-relaxed flex flex-wrap gap-1 max-h-[380px] overflow-y-auto">
              {protein.residues.map((res) => {
                const isHighlighted =
                  activeRange &&
                  res.index >= activeRange.start &&
                  res.index <= activeRange.end;

                let bgClass = 'bg-white text-slate-800 border-slate-200';
                if (res.plddt > 90)
                  bgClass = 'bg-blue-600/10 text-blue-950 border-blue-200';
                else if (res.plddt > 70)
                  bgClass = 'bg-sky-500/10 text-sky-950 border-sky-200';
                else if (res.plddt > 50)
                  bgClass = 'bg-amber-400/15 text-amber-950 border-amber-200';
                else
                  bgClass = 'bg-orange-500/15 text-orange-950 border-orange-200';

                if (isHighlighted) {
                  bgClass =
                    'bg-emerald-600 text-white border-emerald-700 font-bold ring-2 ring-emerald-400';
                }

                return (
                  <button
                    key={res.index}
                    type="button"
                    onClick={() =>
                      onSelectFeature(
                        res.index,
                        res.index,
                        `Aminosäure ${res.code3}${res.index} (pLDDT ${res.plddt.toFixed(1)})`,
                        false
                      )
                    }
                    title={`AS ${res.index}: ${res.code3} · pLDDT: ${res.plddt.toFixed(1)} · XYZ: (${res.x.toFixed(1)}, ${res.y.toFixed(1)}, ${res.z.toFixed(1)})`}
                    className={`w-6 h-6 flex items-center justify-center rounded border text-[11px] transition-transform hover:scale-110 ${bgClass}`}
                  >
                    {res.code1}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
