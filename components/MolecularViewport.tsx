'use client';

import React, {
  useEffect,
  useRef,
  useState,
  useImperativeHandle,
  forwardRef,
  useCallback,
} from 'react';
import {
  LoadedProteinBundle,
  AA_FULL_NAME_DE,
  KYTE_DOOLITTLE,
} from '@/lib/biolab-api';
import {
  RotateCcw,
  Orbit,
  Crosshair,
  Sun,
  Moon,
  Layers,
  ZoomIn,
  ZoomOut,
  Compass,
} from 'lucide-react';

export type ColoringMode = 'plddt' | 'ribbon' | 'hydrophobicity';

export interface AuraProbeState {
  startResidue: number;
  endResidue: number;
  label: string;
  x: number;
  y: number;
  z: number;
  localPlddt: number;
  participatingResidues: {
    index: number;
    code1: string;
    code3: string;
    nameDe: string;
    functionalGroup: string;
    plddt: number;
  }[];
}

export interface MolecularViewportHandle {
  flyToResidues: (
    startResidue: number,
    endResidue: number,
    label: string
  ) => AuraProbeState | null;
  setColoringMode: (mode: ColoringMode) => void;
  resetCameraOrbit: () => void;
  captureSnapshot: () => string | null;
}

interface MolecularViewportProps {
  protein: LoadedProteinBundle | null;
  loading: boolean;
  coloringMode: ColoringMode;
  onColoringModeChange: (mode: ColoringMode) => void;
  activeProbe: AuraProbeState | null;
  onProbeChange: (probe: AuraProbeState | null) => void;
  onAskAuraAboutProbe?: (probe: AuraProbeState) => void;
}

const MolecularViewport = forwardRef<
  MolecularViewportHandle,
  MolecularViewportProps
>(function MolecularViewport(
  {
    protein,
    loading,
    coloringMode,
    onColoringModeChange,
    activeProbe,
    onProbeChange,
    onAskAuraAboutProbe,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<any>(null);
  const $3DmolRef = useRef<any>(null);
  const [darkCanvas, setDarkCanvas] = useState<boolean>(false);
  const [isOrbiting, setIsOrbiting] = useState<boolean>(false);
  const [showSurface, setShowSurface] = useState<boolean>(false);

  // Apply base coloring scheme to the loaded 3D model
  const applyBaseStyle = useCallback(
    (
      viewer: any,
      mode: ColoringMode,
      prot: LoadedProteinBundle | null,
      probe: AuraProbeState | null
    ) => {
      if (!viewer || !prot) return;

      viewer.removeAllShapes();
      viewer.removeAllLabels();
      viewer.removeAllSurfaces();

      const secondaryLookup = new Map<number, 'helix' | 'sheet' | 'coil'>();
      prot.residues.forEach((r) => {
        secondaryLookup.set(r.index, r.secondaryStructure);
      });

      const colorFunc = (atom: any) => {
        if (mode === 'plddt') {
          const b = atom.b ?? 85;
          if (b > 90) return '#0053D6'; // Very High (>90)
          if (b > 70) return '#65CBF3'; // Confident (70-90)
          if (b > 50) return '#FFDB13'; // Low (50-70)
          return '#FF7D45'; // Very Low (<50)
        }
        if (mode === 'ribbon') {
          const ss = secondaryLookup.get(atom.resi) || atom.ss;
          if (ss === 'helix' || ss === 'h') return '#2563EB'; // Lab Blue for Alpha-Helix
          if (ss === 'sheet' || ss === 's') return '#059669'; // Emerald for Beta-Sheet
          return '#94A3B8'; // Slate for Loops/Coils
        }
        if (mode === 'hydrophobicity') {
          const code1 = prot.sequence[atom.resi - 1] || 'A';
          const hydro = KYTE_DOOLITTLE[code1] ?? 0;
          if (hydro >= 2.0) return '#059669'; // Strongly Hydrophobic (Core) - Emerald
          if (hydro >= 0.0) return '#34D399'; // Mildly Hydrophobic - Light Emerald
          if (hydro >= -2.0) return '#94A3B8'; // Neutral - Slate
          return '#1D4ED8'; // Hydrophilic / Polar Charged - Lab Blue
        }
        return '#2563EB';
      };

      // Base cartoon representation
      viewer.setStyle(
        {},
        {
          cartoon: {
            colorfunc: colorFunc,
            arrows: true,
            tubes: false,
            opacity: probe ? 0.82 : 1.0,
          },
        }
      );

      // Highlight disulfide bonds subtly if present
      const disulfides = prot.features.filter(
        (f) => f.category === 'Disulfide bond'
      );
      if (disulfides.length > 0 && !probe) {
        const disResi = Array.from(
          new Set(disulfides.flatMap((d) => [d.start, d.end]))
        );
        viewer.addStyle(
          { resi: disResi },
          {
            stick: { radius: 0.14, colorscheme: 'Jmol' },
          }
        );
      }

      // Optional translucent molecular surface
      if (showSurface && $3DmolRef.current) {
        viewer.addSurface(
          $3DmolRef.current.SurfaceType.VDW,
          {
            opacity: 0.16,
            color: darkCanvas ? '#38BDF8' : '#2563EB',
          },
          {}
        );
      }

      // If Aura-Sonde (probe) is active, highlight target residues + place 3D pointer
      if (probe) {
        const range: number[] = [];
        for (let r = probe.startResidue; r <= probe.endResidue; r++) {
          range.push(r);
        }

        // Glowing sticks & spheres on the functional active/binding residues
        viewer.addStyle(
          { resi: range },
          {
            stick: {
              radius: 0.28,
              colorscheme: 'greenCarbon',
            },
            sphere: {
              scale: 0.34,
              colorscheme: 'greenCarbon',
            },
          }
        );

        // Outer translucent Aura-Sonde beacon sphere at exact 3D centroid
        viewer.addSphere({
          center: { x: probe.x, y: probe.y, z: probe.z },
          radius: Math.min(6.5, Math.max(2.6, range.length * 0.45)),
          color: '#10B981',
          opacity: 0.22,
          wireframe: false,
        });

        // Inner high-precision core marker
        viewer.addSphere({
          center: { x: probe.x, y: probe.y, z: probe.z },
          radius: 0.9,
          color: '#059669',
          opacity: 0.9,
        });

        // 3D Pointer Callout ("Aura-Sonde") attached in 3D coordinate space
        viewer.addLabel(`✦ AURA-SONDE: ${probe.label}`, {
          position: { x: probe.x, y: probe.y + 2.2, z: probe.z },
          backgroundColor: '#0F172A',
          backgroundOpacity: 0.9,
          fontColor: '#F8FAFC',
          fontSize: 12,
          borderThickness: 1,
          borderColor: '#10B981',
          inFront: true,
          showBackground: true,
        });
      }

      viewer.render();
    },
    [darkCanvas, showSurface]
  );

  // Execute camera flight & probe calculation for given residue span
  const executeFlyToResidues = useCallback(
    (
      startResidue: number,
      endResidue: number,
      label: string
    ): AuraProbeState | null => {
      if (!protein || !viewerRef.current) return null;
      const viewer = viewerRef.current;

      const s = Math.max(1, Math.min(startResidue, endResidue));
      const e = Math.min(protein.length, Math.max(startResidue, endResidue));

      const range: number[] = [];
      for (let r = s; r <= e; r++) range.push(r);

      // Stop orbit so camera focuses smoothly on target coordinates
      viewer.spin(false);
      setIsOrbiting(false);

      // Calculate exact 3D centroid from loaded 3Dmol model atoms or parsed CA residues
      const selectedAtoms: any[] = viewer.selectedAtoms({ resi: range }) || [];
      let cx = 0;
      let cy = 0;
      let cz = 0;
      let bSum = 0;

      if (selectedAtoms.length > 0) {
        selectedAtoms.forEach((a) => {
          cx += a.x;
          cy += a.y;
          cz += a.z;
          bSum += a.b ?? 85;
        });
        cx /= selectedAtoms.length;
        cy /= selectedAtoms.length;
        cz /= selectedAtoms.length;
        bSum /= selectedAtoms.length;
      } else {
        const fallbackRes = protein.residues.filter(
          (r) => r.index >= s && r.index <= e
        );
        if (fallbackRes.length > 0) {
          fallbackRes.forEach((r) => {
            cx += r.x;
            cy += r.y;
            cz += r.z;
            bSum += r.plddt;
          });
          cx /= fallbackRes.length;
          cy /= fallbackRes.length;
          cz /= fallbackRes.length;
          bSum /= fallbackRes.length;
        }
      }

      // Extract participating residues and their biochemical functional groups
      const participatingResidues = protein.residues
        .filter((r) => r.index >= s && r.index <= e)
        .slice(0, 8)
        .map((r) => {
          const meta = AA_FULL_NAME_DE[r.code1] || {
            name: r.code3,
            prop: 'Peptidbindung / Seitenkette',
          };
          return {
            index: r.index,
            code1: r.code1,
            code3: r.code3,
            nameDe: meta.name,
            functionalGroup: meta.prop,
            plddt: r.plddt,
          };
        });

      const newProbe: AuraProbeState = {
        startResidue: s,
        endResidue: e,
        label,
        x: cx,
        y: cy,
        z: cz,
        localPlddt: bSum || protein.alphafold.meanPlddt,
        participatingResidues,
      };

      onProbeChange(newProbe);
      applyBaseStyle(viewer, coloringMode, protein, newProbe);

      // Smooth 3D camera flight to the target residues
      viewer.zoomTo({ resi: range }, 900);
      setTimeout(() => {
        if (viewerRef.current) {
          viewerRef.current.zoom(0.82, 350);
          viewerRef.current.render();
        }
      }, 920);

      return newProbe;
    },
    [protein, coloringMode, applyBaseStyle, onProbeChange]
  );

  const executeResetCameraOrbit = useCallback(() => {
    if (!viewerRef.current || !protein) return;
    const viewer = viewerRef.current;
    onProbeChange(null);
    applyBaseStyle(viewer, coloringMode, protein, null);
    viewer.zoomTo({}, 800);
    viewer.spin('y', 0.55);
    setIsOrbiting(true);
  }, [protein, coloringMode, applyBaseStyle, onProbeChange]);

  const captureCanvasSnapshot = useCallback((): string | null => {
    if (!containerRef.current) return null;
    try {
      const canvasEl = containerRef.current.querySelector(
        'canvas'
      ) as HTMLCanvasElement | null;
      if (!canvasEl) return null;
      if (viewerRef.current) {
        viewerRef.current.render();
      }
      // Create a scaled-down 512px wide JPEG snapshot for efficient 1-FPS streaming to Gemini Live
      const offscreen = document.createElement('canvas');
      const targetWidth = 480;
      const ratio = canvasEl.height / (canvasEl.width || 1);
      offscreen.width = targetWidth;
      offscreen.height = Math.round(targetWidth * ratio);
      const ctx = offscreen.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(canvasEl, 0, 0, offscreen.width, offscreen.height);
      const dataUrl = offscreen.toDataURL('image/jpeg', 0.65);
      const base64 = dataUrl.split(',')[1];
      return base64 || null;
    } catch {
      return null;
    }
  }, []);

  // Expose imperative methods for Aura Function Calling & Live 1-FPS Vision
  useImperativeHandle(
    ref,
    () => ({
      flyToResidues: (start, end, label) => {
        return executeFlyToResidues(start, end, label);
      },
      setColoringMode: (mode: ColoringMode) => {
        onColoringModeChange(mode);
        if (viewerRef.current && protein) {
          applyBaseStyle(viewerRef.current, mode, protein, activeProbe);
        }
      },
      resetCameraOrbit: () => {
        executeResetCameraOrbit();
      },
      captureSnapshot: () => {
        return captureCanvasSnapshot();
      },
    }),
    [
      executeFlyToResidues,
      executeResetCameraOrbit,
      captureCanvasSnapshot,
      onColoringModeChange,
      protein,
      activeProbe,
      applyBaseStyle,
    ]
  );

  // Initialize 3Dmol WebGL viewer on client
  useEffect(() => {
    let isMounted = true;
    let resizeObserver: ResizeObserver | null = null;

    async function initViewer() {
      if (!containerRef.current) return;
      const $3Dmol = await import('3dmol');
      if (!isMounted || !containerRef.current) return;

      $3DmolRef.current = $3Dmol;
      const viewer = $3Dmol.createViewer(containerRef.current, {
        backgroundColor: darkCanvas ? '#0F172A' : '#F1F5F9',
        antialias: true,
      });
      viewerRef.current = viewer;

      resizeObserver = new ResizeObserver(() => {
        if (viewerRef.current) {
          viewerRef.current.resize();
          viewerRef.current.render();
        }
      });
      resizeObserver.observe(containerRef.current);
    }

    initViewer();

    return () => {
      isMounted = false;
      if (resizeObserver) resizeObserver.disconnect();
      if (viewerRef.current) {
        try {
          viewerRef.current.spin(false);
          viewerRef.current.clear();
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, []);

  // Update canvas background color when toggled
  useEffect(() => {
    if (viewerRef.current) {
      viewerRef.current.setBackgroundColor(darkCanvas ? '#0F172A' : '#F1F5F9');
      viewerRef.current.render();
    }
  }, [darkCanvas]);

  // Load new protein model whenever `protein` changes
  useEffect(() => {
    if (!protein || !viewerRef.current) return;
    const viewer = viewerRef.current;

    viewer.spin(false);
    setIsOrbiting(false);
    viewer.clear();

    viewer.addModel(protein.structureData, protein.structureFormat);

    // Enable interactive atom click picking
    viewer.setClickable({}, true, (atom: any) => {
      if (!atom || !atom.resi) return;
      const resIdx = Number(atom.resi);
      const code1 = protein.sequence[resIdx - 1] || '';
      const aaMeta = AA_FULL_NAME_DE[code1];
      const matchingFeature = protein.features.find(
        (f) => resIdx >= f.start && resIdx <= f.end
      );
      const label = matchingFeature
        ? `${matchingFeature.category}: ${matchingFeature.description}`
        : `Aminosäure ${atom.resn || code1}${resIdx}${aaMeta ? ` (${aaMeta.name})` : ''}`;

      executeFlyToResidues(resIdx, resIdx, label);
    });

    applyBaseStyle(viewer, coloringMode, protein, null);
    viewer.zoomTo();
    viewer.render();
  }, [protein]);

  // Re-apply style when coloringMode or surface toggle changes
  useEffect(() => {
    if (viewerRef.current && protein) {
      applyBaseStyle(viewerRef.current, coloringMode, protein, activeProbe);
    }
  }, [coloringMode, showSurface, protein, activeProbe, applyBaseStyle]);

  const toggleOrbit = () => {
    if (!viewerRef.current) return;
    if (isOrbiting) {
      viewerRef.current.spin(false);
      setIsOrbiting(false);
    } else {
      viewerRef.current.spin('y', 0.55);
      setIsOrbiting(true);
    }
  };

  return (
    <div className="relative flex flex-col w-full h-full bg-[#F1F5F9] rounded-xl border border-slate-200 overflow-hidden select-none">
      {/* Top Overlay Toolbar: Coloring Mode Switcher & Camera Controls */}
      <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        {/* Left: Coloring Mode Segmented Control */}
        <div className="flex items-center gap-1 p-1 bg-white/90 backdrop-blur-md border border-slate-200/90 rounded-lg shadow-xs pointer-events-auto">
          <button
            type="button"
            onClick={() => onColoringModeChange('plddt')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              coloringMode === 'plddt'
                ? 'bg-blue-600 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            pLDDT-Konfidenz
          </button>
          <button
            type="button"
            onClick={() => onColoringModeChange('ribbon')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              coloringMode === 'ribbon'
                ? 'bg-blue-600 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Struktur (Ribbon)
          </button>
          <button
            type="button"
            onClick={() => onColoringModeChange('hydrophobicity')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              coloringMode === 'hydrophobicity'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Hydrophobie
          </button>
        </div>

        {/* Right: 3D Scene & Orbit Controls */}
        <div className="flex items-center gap-1.5 p-1 bg-white/90 backdrop-blur-md border border-slate-200/90 rounded-lg shadow-xs pointer-events-auto">
          <button
            type="button"
            onClick={toggleOrbit}
            title="360°-Übersichtsfahrt (Orbit)"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              isOrbiting
                ? 'bg-emerald-600 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Orbit className="w-3.5 h-3.5" />
            <span>360° Orbit</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSurface((s) => !s)}
            title="Moleküloberfläche (Van-der-Waals) ein-/ausblenden"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              showSurface
                ? 'bg-blue-600 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Oberfläche</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (viewerRef.current) {
                viewerRef.current.zoom(1.25, 250);
              }
            }}
            title="Vergrößern"
            className="p-1.5 text-slate-700 hover:bg-slate-100 rounded-md transition-colors"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (viewerRef.current) {
                viewerRef.current.zoom(0.8, 250);
              }
            }}
            title="Verkleinern"
            className="p-1.5 text-slate-700 hover:bg-slate-100 rounded-md transition-colors"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (!viewerRef.current || !protein) return;
              viewerRef.current.spin(false);
              setIsOrbiting(false);
              onProbeChange(null);
              applyBaseStyle(viewerRef.current, coloringMode, protein, null);
              viewerRef.current.zoomTo({}, 600);
            }}
            title="Kamera zurücksetzen"
            className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={() => setDarkCanvas((d) => !d)}
            title="Hintergrund Hell / Dunkel umschalten"
            className="p-1.5 text-slate-700 hover:bg-slate-100 rounded-md transition-colors"
          >
            {darkCanvas ? (
              <Sun className="w-3.5 h-3.5 text-amber-500" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-slate-600" />
            )}
          </button>
        </div>
      </div>

      {/* Main 3Dmol WebGL Canvas */}
      <div
        ref={containerRef}
        className="w-full h-full flex-1 cursor-crosshair"
        style={{ minHeight: '420px' }}
      />

      {/* Loading Overlay */}
      {loading && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-50/80 backdrop-blur-xs">
          <div className="w-10 h-10 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mb-3" />
          <p className="text-sm font-semibold text-slate-900">
            Lade 3D-Struktur &amp; UniProt-Annotationen…
          </p>
          <p className="text-xs font-mono text-slate-500 mt-1">
            AlphaFold DB v6 · Koordinaten &amp; PAE-Matrix werden berechnet
          </p>
        </div>
      )}

      {/* Floating Active "Aura-Sonde" 3D Telemetry Card */}
      {activeProbe && (
        <div className="absolute bottom-14 left-3 z-20 max-w-md bg-white/95 backdrop-blur-md border border-emerald-500/70 rounded-xl p-3.5 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <Crosshair className="w-4 h-4 text-emerald-600 shrink-0" />
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-emerald-700 font-semibold">
                  Aura-Sonde aktiv · Position AS {activeProbe.startResidue}
                  {activeProbe.endResidue !== activeProbe.startResidue
                    ? `–${activeProbe.endResidue}`
                    : ''}
                </div>
                <h4 className="text-sm font-semibold text-slate-900 leading-snug">
                  {activeProbe.label}
                </h4>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onProbeChange(null);
                if (viewerRef.current && protein) {
                  applyBaseStyle(
                    viewerRef.current,
                    coloringMode,
                    protein,
                    null
                  );
                  viewerRef.current.zoomTo({}, 600);
                }
              }}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 px-1.5 py-0.5 rounded"
            >
              Schließen
            </button>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-slate-600 border-t border-slate-100 pt-2">
            <span>
              XYZ: ({activeProbe.x.toFixed(1)}, {activeProbe.y.toFixed(1)},{' '}
              {activeProbe.z.toFixed(1)}) Å
            </span>
            <span aria-hidden="true">·</span>
            <span>Lokaler pLDDT: {activeProbe.localPlddt.toFixed(1)}</span>
          </div>

          {activeProbe.participatingResidues.length > 0 && (
            <div className="mt-2 space-y-1 max-h-28 overflow-y-auto pr-1">
              <div className="text-[11px] font-medium text-slate-500">
                Beteiligte Aminosäuren &amp; funktionelle Gruppen:
              </div>
              {activeProbe.participatingResidues.map((res) => (
                <div
                  key={res.index}
                  className="text-xs flex items-baseline justify-between gap-2 text-slate-700"
                >
                  <span className="font-mono font-semibold text-slate-900 shrink-0">
                    {res.code3}
                    {res.index} ({res.nameDe})
                  </span>
                  <span className="text-[11px] text-slate-500 truncate">
                    {res.functionalGroup}
                  </span>
                </div>
              ))}
            </div>
          )}

          {onAskAuraAboutProbe && (
            <div className="mt-2.5 pt-2 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => onAskAuraAboutProbe(activeProbe)}
                className="flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Von Aura biochemisch erklären lassen</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Bottom Color Legend Bar */}
      <div className="absolute bottom-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white/90 backdrop-blur-md border border-slate-200/90 rounded-lg text-xs">
        {coloringMode === 'plddt' && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-medium text-slate-700">
              AlphaFold pLDDT-Konfidenz:
            </span>
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#0053D6] inline-block" />
              Sehr hoch (&gt;90)
            </span>
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#65CBF3] inline-block" />
              Sicher (70–90)
            </span>
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#FFDB13] inline-block" />
              Niedrig (50–70)
            </span>
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#FF7D45] inline-block" />
              Ungeordnet (&lt;50)
            </span>
          </div>
        )}

        {coloringMode === 'ribbon' && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-medium text-slate-700">
              Sekundärstruktur (Ribbon):
            </span>
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#2563EB] inline-block" />
              α-Helix
            </span>
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#059669] inline-block" />
              β-Faltblatt (Sheet)
            </span>
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#94A3B8] inline-block" />
              Schleife / Coil
            </span>
          </div>
        )}

        {coloringMode === 'hydrophobicity' && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-medium text-slate-700">
              Kyte-Doolittle Hydrophobie:
            </span>
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#059669] inline-block" />
              Stark hydrophob (Kern)
            </span>
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#94A3B8] inline-block" />
              Neutral
            </span>
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#1D4ED8] inline-block" />
              Hydrophil / Polar (Oberfläche)
            </span>
          </div>
        )}

        <div className="text-[11px] font-mono text-slate-500 hidden sm:block">
          Klick auf Atom = Aura-Sonde positionieren · Mausrad = Zoom
        </div>
      </div>
    </div>
  );
});

export default MolecularViewport;
