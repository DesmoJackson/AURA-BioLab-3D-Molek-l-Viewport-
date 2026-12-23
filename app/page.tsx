'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  loadFullProteinPipeline,
  LoadedProteinBundle,
} from '@/lib/biolab-api';
import MolecularViewport, {
  MolecularViewportHandle,
  ColoringMode,
  AuraProbeState,
} from '@/components/MolecularViewport';
import DataInspectorPanel from '@/components/DataInspectorPanel';
import AuraCopilotBar, {
  ChatTurn,
  KnowledgeLevel,
  AuraToolCallRecord,
  LiveConnectionState,
} from '@/components/AuraCopilotBar';
import { Search, Crosshair, AlertCircle, Radio } from 'lucide-react';

const PRESET_PROTEINS = [
  { label: 'Lysozym C', query: 'P61626', sub: 'P61626 · Katalytische Dyade' },
  {
    label: 'Menschliches Insulin',
    query: 'P01308',
    sub: 'P01308 · Peptidhormon',
  },
  { label: 'Hämoglobin β', query: 'P68871', sub: 'P68871 · Häm-Bindung' },
  { label: 'Carboanhydrase 2', query: 'P00918', sub: 'P00918 · Zink-Zentrum' },
  { label: 'Tumorprotein p53', query: 'P04637', sub: 'P04637 · DNA-Domäne' },
];

// Helper: Encode Float32Array (-1..1) from 16kHz AudioContext to 16-bit Little-Endian PCM Base64
function float32ToPcm16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(
      null,
      Array.from(bytes.subarray(i, i + chunkSize))
    );
  }
  return btoa(binary);
}

// Helper: Decode 16-bit Little-Endian PCM Base64 from Gemini Live (24kHz) into Float32Array
function pcm16Base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768.0;
  }
  return float32;
}

export default function BioLabDashboardPage() {
  const viewportRef = useRef<MolecularViewportHandle | null>(null);

  const [protein, setProtein] = useState<LoadedProteinBundle | null>(null);
  const proteinRef = useRef<LoadedProteinBundle | null>(null);
  useEffect(() => {
    proteinRef.current = protein;
  }, [protein]);

  const [loadingProtein, setLoadingProtein] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState<string>('');

  const [coloringMode, setColoringMode] = useState<ColoringMode>('plddt');
  const [activeProbe, setActiveProbe] = useState<AuraProbeState | null>(null);

  const [knowledgeLevel, setKnowledgeLevel] =
    useState<KnowledgeLevel>('advanced');
  const knowledgeLevelRef = useRef<KnowledgeLevel>('advanced');
  useEffect(() => {
    knowledgeLevelRef.current = knowledgeLevel;
  }, [knowledgeLevel]);

  const [isThinking, setIsThinking] = useState<boolean>(false);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(true);

  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      id: 'welcome-turn',
      role: 'assistant',
      content:
        'Willkommen im AURA BioLab. Menschliches Lysozym C (UniProt P61626) ist im 3D-Viewport geladen. Starte den „AURA Live-Stream“ für ein durchgehendes Echtzeit-Sprachgespräch mit gemini-3.8-live-extended-thinking (inkl. Live-Transkription, Barge-In & 1-FPS-3D-Vision) oder nutze parallel die Text- und Schnellbefehle.',
      timestamp: 'Bereit',
    },
  ]);

  // --- GEMINI 3.8 LIVE EXTENDED THINKING STATE & REFS ---
  const [liveState, setLiveState] =
    useState<LiveConnectionState>('disconnected');
  const [activeLiveModel, setActiveLiveModel] = useState<string>(
    'gemini-3.8-live-extended-thinking'
  );
  const [liveDurationSec, setLiveDurationSec] = useState<number>(0);
  const [isMicMuted, setIsMicMuted] = useState<boolean>(false);
  const isMicMutedRef = useRef<boolean>(false);

  const [visionEnabled, setVisionEnabled] = useState<boolean>(true);
  const visionEnabledRef = useRef<boolean>(true);

  const [liveUserTranscript, setLiveUserTranscript] = useState<string>('');
  const [liveAuraTranscript, setLiveAuraTranscript] = useState<string>('');
  const liveUserTranscriptRef = useRef<string>('');
  const liveAuraTranscriptRef = useRef<string>('');
  const pendingLiveToolsRef = useRef<AuraToolCallRecord[]>([]);

  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [isAuraSpeakingLive, setIsAuraSpeakingLive] = useState<boolean>(false);

  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const scheduledSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const visionIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const durationIntervalRef = useRef<NodeJS.Timeout | null>(null);

  // Stop all scheduled 24kHz Gemini Live audio chunks immediately (Barge-In / Cleanup)
  const flushLiveAudioQueue = useCallback(() => {
    scheduledSourcesRef.current.forEach((src) => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore already stopped
      }
    });
    scheduledSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setIsAuraSpeakingLive(false);
  }, []);

  // Schedule incoming 24kHz PCM audio chunk from Gemini Live gaplessly
  const scheduleLiveAudioChunk = useCallback((base64Pcm24k: string) => {
    const outCtx = outputAudioCtxRef.current;
    if (!outCtx) return;

    if (outCtx.state === 'suspended') {
      outCtx.resume().catch(() => {});
    }

    const float32Data = pcm16Base64ToFloat32(base64Pcm24k);
    if (float32Data.length === 0) return;

    const audioBuffer = outCtx.createBuffer(1, float32Data.length, 24000);
    audioBuffer.getChannelData(0).set(float32Data);

    const source = outCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(outCtx.destination);

    const now = outCtx.currentTime;
    const startTime = Math.max(now + 0.015, nextStartTimeRef.current);
    source.start(startTime);
    nextStartTimeRef.current = startTime + audioBuffer.duration;

    scheduledSourcesRef.current.add(source);
    setIsAuraSpeakingLive(true);

    source.onended = () => {
      scheduledSourcesRef.current.delete(source);
      if (scheduledSourcesRef.current.size === 0) {
        setIsAuraSpeakingLive(false);
      }
    };
  }, []);

  // Speak text using Web Speech API (Fallback when Live mode is disconnected)
  const speakFallbackText = useCallback(
    (text: string) => {
      if (
        liveState === 'connected' ||
        typeof window === 'undefined' ||
        !('speechSynthesis' in window)
      ) {
        return;
      }
      window.speechSynthesis.cancel();
      if (!voiceEnabled || !text.trim()) return;

      const cleanSpeech = text
        .replace(/[*#_`~]/g, '')
        .replace(/pLDDT/g, 'p-L-D-D-T')
        .replace(/PAE/g, 'P-A-E');

      const utterance = new SpeechSynthesisUtterance(cleanSpeech);
      utterance.lang = 'de-DE';
      utterance.rate = 1.02;

      const voices = window.speechSynthesis.getVoices();
      const germanVoice =
        voices.find(
          (v) =>
            v.lang.startsWith('de') && v.name.toLowerCase().includes('google')
        ) || voices.find((v) => v.lang.startsWith('de'));
      if (germanVoice) {
        utterance.voice = germanVoice;
      }

      window.speechSynthesis.speak(utterance);
    },
    [voiceEnabled, liveState]
  );

  // Load protein live from UniProt + AlphaFold DB
  const handleLoadProtein = useCallback(
    async (
      query: string,
      announce = false
    ): Promise<LoadedProteinBundle | null> => {
      setLoadingProtein(true);
      setErrorMsg(null);
      setActiveProbe(null);

      try {
        const bundle = await loadFullProteinPipeline(query);
        setProtein(bundle);
        proteinRef.current = bundle;

        // If Gemini Live is connected, synchronize the new protein context into the active stream
        if (
          wsRef.current &&
          wsRef.current.readyState === WebSocket.OPEN &&
          announce
        ) {
          const featuresSummary = bundle.features
            .slice(0, 15)
            .map(
              (f) =>
                `[${f.category}] AS ${f.start}–${f.end}: ${f.description}`
            )
            .join('; ');
          wsRef.current.send(
            JSON.stringify({
              type: 'contextUpdate',
              summary: `Der Nutzer hat soeben ein neues Protein geladen: ${bundle.proteinName} (UniProt ${bundle.accession}, ${bundle.organism}, ${bundle.length} AS, Ø pLDDT ${bundle.alphafold.meanPlddt.toFixed(1)}). Wichtige UniProt-Zentren: ${featuresSummary}. Begrüße das neue Molekül kurz.`,
            })
          );
        } else if (announce) {
          const activeCount = bundle.features.filter(
            (f) => f.category === 'Active site'
          ).length;
          const bindingCount = bundle.features.filter(
            (f) => f.category === 'Binding site'
          ).length;
          const summaryMsg = `${bundle.proteinName} (${bundle.accession}, ${bundle.organism}) wurde live aus UniProtKB und AlphaFold DB geladen (${bundle.length} Aminosäuren, mittlerer pLDDT ${bundle.alphafold.meanPlddt.toFixed(1)}). Es wurden ${activeCount} aktive Zentren und ${bindingCount} Bindungstaschen extrahiert.`;
          setMessages((prev) => [
            ...prev,
            {
              id: `sys-${Date.now()}`,
              role: 'assistant',
              content: summaryMsg,
              toolCalls: [{ name: 'loadProtein', args: { query } }],
              timestamp: new Date().toLocaleTimeString('de-DE', {
                hour: '2-digit',
                minute: '2-digit',
              }),
            },
          ]);
          speakFallbackText(summaryMsg);
        }
        return bundle;
      } catch (err: any) {
        const msg =
          err?.message ||
          `Fehler beim Laden von „${query}“ aus UniProt / AlphaFold DB.`;
        setErrorMsg(msg);
        return null;
      } finally {
        setLoadingProtein(false);
      }
    },
    [speakFallbackText]
  );

  // Initial load on mount: Human Lysozyme C (P61626)
  useEffect(() => {
    handleLoadProtein('P61626', false);
  }, [handleLoadProtein]);

  // Execute tool calls received from Gemini Live (`toolCall`) and send `toolResponse` back
  const handleLiveToolCalls = useCallback(
    async (functionCalls: { id: string; name: string; args: any }[]) => {
      const functionResponses: any[] = [];

      for (const fc of functionCalls) {
        const { id, name, args } = fc;
        pendingLiveToolsRef.current.push({ name, args: args || {} });

        if (name === 'loadProtein') {
          const query = String(args?.query || 'P61626');
          const loaded = await handleLoadProtein(query, false);
          if (loaded) {
            functionResponses.push({
              id,
              name,
              response: {
                result: {
                  status: 'success',
                  accession: loaded.accession,
                  proteinName: loaded.proteinName,
                  organism: loaded.organism,
                  length: loaded.length,
                  meanPlddt: loaded.alphafold.meanPlddt,
                  structuralSynthesis: loaded.alphafold.structuralSynthesis,
                  features: loaded.features.slice(0, 15).map((f) => ({
                    category: f.category,
                    start: f.start,
                    end: f.end,
                    description: f.description,
                  })),
                },
              },
            });
          } else {
            functionResponses.push({
              id,
              name,
              response: {
                error: `Protein "${query}" konnte nicht gefunden werden.`,
              },
            });
          }
        } else if (name === 'flyToResidues') {
          const start = Number(args?.startResidue) || 1;
          const end = Number(args?.endResidue) || start;
          const label =
            String(args?.label || '') || `Zielregion AS ${start}–${end}`;
          const probe = viewportRef.current?.flyToResidues(start, end, label);

          functionResponses.push({
            id,
            name,
            response: {
              result: {
                status: 'camera_focused_and_highlighted',
                startResidue: start,
                endResidue: end,
                label,
                coordinatesAngstrom: probe
                  ? {
                      x: Number(probe.x.toFixed(2)),
                      y: Number(probe.y.toFixed(2)),
                      z: Number(probe.z.toFixed(2)),
                    }
                  : null,
                localPlddt: probe ? Number(probe.localPlddt.toFixed(1)) : null,
                participatingResidues: probe?.participatingResidues || [],
              },
            },
          });
        } else if (name === 'setColoringMode') {
          const modeRaw = String(args?.mode || 'plddt').toLowerCase();
          const validMode: ColoringMode =
            modeRaw === 'ribbon' || modeRaw === 'hydrophobicity'
              ? (modeRaw as ColoringMode)
              : 'plddt';
          viewportRef.current?.setColoringMode(validMode);
          functionResponses.push({
            id,
            name,
            response: {
              result: {
                status: 'coloring_mode_updated',
                activeMode: validMode,
              },
            },
          });
        } else if (name === 'resetCameraOrbit') {
          viewportRef.current?.resetCameraOrbit();
          functionResponses.push({
            id,
            name,
            response: {
              result: {
                status: 'orbit_360_started',
              },
            },
          });
        }
      }

      if (
        wsRef.current &&
        wsRef.current.readyState === WebSocket.OPEN &&
        functionResponses.length > 0
      ) {
        wsRef.current.send(
          JSON.stringify({
            type: 'toolResponse',
            functionResponses,
          })
        );
      }
    },
    [handleLoadProtein]
  );

  // Stop & Clean up Gemini Live Session
  const stopLiveSession = useCallback(() => {
    if (visionIntervalRef.current) {
      clearInterval(visionIntervalRef.current);
      visionIntervalRef.current = null;
    }
    if (durationIntervalRef.current) {
      clearInterval(durationIntervalRef.current);
      durationIntervalRef.current = null;
    }
    if (scriptProcessorRef.current) {
      try {
        scriptProcessorRef.current.disconnect();
      } catch {}
      scriptProcessorRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }
    flushLiveAudioQueue();
    if (outputAudioCtxRef.current) {
      outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }
    setLiveState('disconnected');
    setAudioLevel(0);
    setLiveUserTranscript('');
    setLiveAuraTranscript('');
    liveUserTranscriptRef.current = '';
    liveAuraTranscriptRef.current = '';
  }, [flushLiveAudioQueue]);

  // Start Full-Duplex Gemini 3.8 Live Extended Thinking Session
  const startLiveSession = useCallback(async () => {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setErrorMsg(null);
      setLiveState('connecting');
      setLiveDurationSec(0);

      // 1. Request microphone stream (with echoCancellation & noiseSuppression for clean lab conversation)
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
          sampleRate: 16000,
        },
      });
      mediaStreamRef.current = stream;

      // 2. Initialize separate 16kHz input and 24kHz output AudioContexts per Live API guidelines
      const AudioCtx =
        window.AudioContext || (window as any).webkitAudioContext;
      const inCtx = new AudioCtx({ sampleRate: 16000 });
      const outCtx = new AudioCtx({ sampleRate: 24000 });
      inputAudioCtxRef.current = inCtx;
      outputAudioCtxRef.current = outCtx;

      // 3. Connect WebSocket to /ws/aura-live
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/aura-live`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        const currentProt = proteinRef.current;
        const proteinContext = currentProt
          ? {
              accession: currentProt.accession,
              proteinName: currentProt.proteinName,
              geneName: currentProt.geneName,
              organism: currentProt.organism,
              length: currentProt.length,
              massDa: currentProt.massDa,
              meanPlddt: currentProt.alphafold.meanPlddt,
              structuralSynthesis: currentProt.alphafold.structuralSynthesis,
              functionSummary: currentProt.functionSummary,
              catalyticActivity: currentProt.catalyticActivity,
              features: currentProt.features.slice(0, 25),
            }
          : null;

        ws.send(
          JSON.stringify({
            type: 'init',
            knowledgeLevel: knowledgeLevelRef.current,
            proteinContext,
          })
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);

          if (msg.type === 'sessionReady') {
            setLiveState('connected');
            if (msg.model) setActiveLiveModel(msg.model);

            // Start 10+ minute session duration timer
            durationIntervalRef.current = setInterval(() => {
              setLiveDurationSec((s) => s + 1);
            }, 1000);

            // Start 16kHz PCM microphone capture pipeline
            const source = inCtx.createMediaStreamSource(stream);
            const processor = inCtx.createScriptProcessor(4096, 1, 1);
            scriptProcessorRef.current = processor;

            processor.onaudioprocess = (e) => {
              if (
                isMicMutedRef.current ||
                !wsRef.current ||
                wsRef.current.readyState !== WebSocket.OPEN
              ) {
                setAudioLevel(0);
                return;
              }
              const inputData = e.inputBuffer.getChannelData(0);
              // Compute RMS level for real-time meter
              let sumSq = 0;
              for (let i = 0; i < inputData.length; i += 4) {
                sumSq += inputData[i] * inputData[i];
              }
              const rms = Math.sqrt(sumSq / (inputData.length / 4));
              setAudioLevel(Math.min(1, rms * 6.5));

              const base64Audio = float32ToPcm16Base64(inputData);
              wsRef.current.send(
                JSON.stringify({
                  type: 'audio',
                  data: base64Audio,
                })
              );
            };

            source.connect(processor);
            processor.connect(inCtx.destination);

            // Start 1-FPS 3D Viewport Vision streaming (at most 1 frame/sec per Live API rules)
            visionIntervalRef.current = setInterval(() => {
              if (
                visionEnabledRef.current &&
                wsRef.current &&
                wsRef.current.readyState === WebSocket.OPEN &&
                viewportRef.current
              ) {
                const jpegBase64 = viewportRef.current.captureSnapshot();
                if (jpegBase64) {
                  wsRef.current.send(
                    JSON.stringify({
                      type: 'video',
                      data: jpegBase64,
                    })
                  );
                }
              }
            }, 1500);
          } else if (msg.type === 'audio' && msg.data) {
            scheduleLiveAudioChunk(msg.data);
          } else if (msg.type === 'interrupted') {
            // Instant Barge-In: clear playback queue immediately
            flushLiveAudioQueue();
          } else if (msg.type === 'inputTranscription' && msg.text) {
            liveUserTranscriptRef.current += msg.text;
            setLiveUserTranscript(liveUserTranscriptRef.current.trim());
          } else if (msg.type === 'outputTranscription' && msg.text) {
            liveAuraTranscriptRef.current += msg.text;
            setLiveAuraTranscript(liveAuraTranscriptRef.current.trim());
          } else if (msg.type === 'toolCall' && Array.isArray(msg.functionCalls)) {
            handleLiveToolCalls(msg.functionCalls);
          } else if (msg.type === 'turnComplete') {
            const nowStr = new Date().toLocaleTimeString('de-DE', {
              hour: '2-digit',
              minute: '2-digit',
            });
            const uText = liveUserTranscriptRef.current.trim();
            const aText = liveAuraTranscriptRef.current.trim();
            const toolsUsed = [...pendingLiveToolsRef.current];

            if (uText || aText || toolsUsed.length > 0) {
              setMessages((prev) => {
                const next = [...prev];
                if (uText) {
                  next.push({
                    id: `lu-${Date.now()}-${Math.random()}`,
                    role: 'user',
                    content: uText,
                    timestamp: nowStr,
                  });
                }
                if (aText || toolsUsed.length > 0) {
                  next.push({
                    id: `la-${Date.now()}-${Math.random()}`,
                    role: 'assistant',
                    content:
                      aText ||
                      '3D-Szenen-Steuerung im Live-Stream ausgeführt.',
                    toolCalls: toolsUsed.length > 0 ? toolsUsed : undefined,
                    timestamp: nowStr,
                  });
                }
                return next;
              });
            }

            liveUserTranscriptRef.current = '';
            liveAuraTranscriptRef.current = '';
            pendingLiveToolsRef.current = [];
            setLiveUserTranscript('');
            setLiveAuraTranscript('');
          } else if (msg.type === 'error') {
            setErrorMsg(msg.message || 'Fehler im Gemini Live Stream.');
          } else if (msg.type === 'sessionClosed') {
            stopLiveSession();
          }
        } catch (err) {
          console.error('Error handling Live WS message:', err);
        }
      };

      ws.onerror = () => {
        setErrorMsg(
          'WebSocket-Verbindung zu Gemini Live konnte nicht hergestellt werden.'
        );
        stopLiveSession();
      };

      ws.onclose = () => {
        stopLiveSession();
      };
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
          'Mikrofonzugriff wurde verweigert oder wird nicht unterstützt.'
      );
      stopLiveSession();
    }
  }, [
    scheduleLiveAudioChunk,
    flushLiveAudioQueue,
    handleLiveToolCalls,
    stopLiveSession,
  ]);

  // Cleanup Live session on unmount
  useEffect(() => {
    return () => {
      stopLiveSession();
    };
  }, [stopLiveSession]);

  const handleToggleLiveSession = useCallback(() => {
    if (liveState === 'connected' || liveState === 'connecting') {
      stopLiveSession();
    } else {
      startLiveSession();
    }
  }, [liveState, startLiveSession, stopLiveSession]);

  const handleToggleMicMute = useCallback(() => {
    setIsMicMuted((prev) => {
      const next = !prev;
      isMicMutedRef.current = next;
      return next;
    });
  }, []);

  const handleToggleVision = useCallback(() => {
    setVisionEnabled((prev) => {
      const next = !prev;
      visionEnabledRef.current = next;
      return next;
    });
  }, []);

  // Unified message handler: routes through active Gemini Live WebSocket if connected,
  // or falls back to /api/aura REST endpoint when Live is off
  const handleSendMessageToAura = useCallback(
    async (userText: string, overrideProtein?: LoadedProteinBundle | null) => {
      const nowTime = new Date().toLocaleTimeString('de-DE', {
        hour: '2-digit',
        minute: '2-digit',
      });

      // If Gemini 3.8 Live Extended Thinking stream is active, send directly into the live session!
      if (
        liveState === 'connected' &&
        wsRef.current &&
        wsRef.current.readyState === WebSocket.OPEN
      ) {
        flushLiveAudioQueue();
        setMessages((prev) => [
          ...prev,
          {
            id: `u-live-${Date.now()}`,
            role: 'user',
            content: userText,
            timestamp: nowTime,
          },
        ]);
        wsRef.current.send(
          JSON.stringify({
            type: 'text',
            text: userText,
          })
        );
        return;
      }

      // Fallback when Live stream is not running: call /api/aura
      const currentProt = overrideProtein ?? proteinRef.current;
      const userTurn: ChatTurn = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: userText,
        timestamp: nowTime,
      };

      setMessages((prev) => [...prev, userTurn]);
      setIsThinking(true);

      try {
        const proteinContext = currentProt
          ? {
              accession: currentProt.accession,
              proteinName: currentProt.proteinName,
              geneName: currentProt.geneName,
              organism: currentProt.organism,
              length: currentProt.length,
              massDa: currentProt.massDa,
              meanPlddt: currentProt.alphafold.meanPlddt,
              structuralSynthesis: currentProt.alphafold.structuralSynthesis,
              functionSummary: currentProt.functionSummary,
              catalyticActivity: currentProt.catalyticActivity,
              features: currentProt.features.slice(0, 25),
            }
          : null;

        const res = await fetch('/api/aura', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: userText,
            knowledgeLevel: knowledgeLevelRef.current,
            proteinContext,
            history: messages.slice(-6),
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            data.error || 'Fehler bei der Anfrage an den Aura-Co-Piloten.'
          );
        }

        const toolCalls: AuraToolCallRecord[] = data.toolCalls || [];
        let loadedNewProt: LoadedProteinBundle | null = null;

        for (const tc of toolCalls) {
          if (tc.name === 'loadProtein' && tc.args?.query) {
            loadedNewProt = await handleLoadProtein(
              String(tc.args.query),
              false
            );
          } else if (tc.name === 'setColoringMode' && tc.args?.mode) {
            const m = String(tc.args.mode).toLowerCase();
            if (m === 'ribbon' || m === 'plddt' || m === 'hydrophobicity') {
              viewportRef.current?.setColoringMode(m as ColoringMode);
            }
          } else if (tc.name === 'resetCameraOrbit') {
            viewportRef.current?.resetCameraOrbit();
          } else if (tc.name === 'flyToResidues') {
            const start = Number(tc.args?.startResidue) || 1;
            const end = Number(tc.args?.endResidue) || start;
            const label =
              String(tc.args?.label || '') || `Zielregion AS ${start}–${end}`;
            setTimeout(
              () => {
                viewportRef.current?.flyToResidues(start, end, label);
              },
              loadedNewProt ? 450 : 50
            );
          }
        }

        const replyText =
          data.reply ||
          'Ich habe die gewünschte 3D-Operation im Molekül-Viewport ausgeführt.';

        const assistantTurn: ChatTurn = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: replyText,
          toolCalls,
          timestamp: new Date().toLocaleTimeString('de-DE', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        };

        setMessages((prev) => [...prev, assistantTurn]);
        speakFallbackText(replyText);
      } catch (err: any) {
        const errTurn: ChatTurn = {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: `Hinweis: ${err?.message || 'Verbindungsfehler zum Co-Piloten.'}`,
          timestamp: nowTime,
        };
        setMessages((prev) => [...prev, errTurn]);
      } finally {
        setIsThinking(false);
      }
    },
    [
      liveState,
      flushLiveAudioQueue,
      messages,
      handleLoadProtein,
      speakFallbackText,
    ]
  );

  // Focus primary active site helper
  const focusPrimaryActiveSite = useCallback(() => {
    const currentProt = proteinRef.current;
    if (!currentProt) return;
    const activeSites = currentProt.features.filter(
      (f) => f.category === 'Active site'
    );
    if (activeSites.length > 0) {
      const minStart = Math.min(...activeSites.map((a) => a.start));
      const maxEnd = Math.max(...activeSites.map((a) => a.end));
      const label = `Katalytisches Zentrum (${activeSites
        .map((a) => a.residuesText)
        .join(' & ')})`;
      viewportRef.current?.flyToResidues(minStart, maxEnd, label);
      handleSendMessageToAura(
        `Zeig mir das aktive Zentrum (AS ${minStart}–${maxEnd}) von ${currentProt.proteinName} und erkläre mir detailliert, welche biochemische Reaktion und welche funktionellen Molekülgruppen dort zusammenwirken.`
      );
    } else if (currentProt.features.length > 0) {
      const first = currentProt.features[0];
      viewportRef.current?.flyToResidues(
        first.start,
        first.end,
        `${first.category}: ${first.description}`
      );
      handleSendMessageToAura(
        `Erkläre mir die Struktur und Funktion von ${first.category} (AS ${first.start}–${first.end}: ${first.description}) in ${currentProt.proteinName}.`
      );
    }
  }, [handleSendMessageToAura]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* TOP BAR CONTRACT: Strictly 3 Zones separated by gap-8 */}
      <header className="flex items-center justify-between gap-8 px-6 py-3.5 bg-white border-b border-slate-200">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#viewport"
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          AURA BioLab
        </a>

        {/* Zone 2: 4 concise single-line navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <a
            href="#viewport"
            className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0"
          >
            3D-Molekül-Viewport
          </a>
          <a
            href="#inspector"
            className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0"
          >
            UniProt-Zentren
          </a>
          <a
            href="#inspector"
            className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0"
          >
            pLDDT &amp; PAE-Matrix
          </a>
          <a
            href="#copilot"
            className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0"
          >
            Gemini Live Co-Pilot
          </a>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleToggleLiveSession}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              liveState === 'connected'
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>
              {liveState === 'connected'
                ? 'AURA Live-Stream aktiv'
                : 'AURA Live starten'}
            </span>
          </button>
        </div>
      </header>

      {/* SUB-HEADER WORKBENCH BAR: Live Protein Search & Quick-Try Example Targets */}
      <div className="px-6 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        {/* Live UniProt / AlphaFold Search Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!searchInput.trim()) return;
            handleLoadProtein(searchInput.trim(), true);
            setSearchInput('');
          }}
          className="flex items-center gap-2 flex-1 min-w-[260px] max-w-md"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Protein oder UniProt-ID laden (z. B. Insulin, Lysozym, P04637)…"
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
            />
          </div>
          <button
            type="submit"
            disabled={loadingProtein || !searchInput.trim()}
            className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            Live laden
          </button>
        </form>

        {/* Quick-Try Pre-loaded Biological Targets + Active Site Quick Trigger */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <span className="text-xs text-slate-500 mr-1 whitespace-nowrap shrink-0">
            Labor-Referenzen:
          </span>
          {PRESET_PROTEINS.map((preset) => {
            const isCurrent = protein?.accession === preset.query;
            return (
              <button
                key={preset.query}
                type="button"
                disabled={loadingProtein}
                onClick={() => handleLoadProtein(preset.query, true)}
                title={preset.sub}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  isCurrent
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {preset.label}{' '}
                <span
                  className={`font-mono text-[11px] ${
                    isCurrent ? 'text-blue-100' : 'text-slate-400'
                  }`}
                >
                  {preset.query}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={focusPrimaryActiveSite}
            disabled={!protein || loadingProtein}
            className="ml-1 inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Crosshair className="w-3.5 h-3.5 text-emerald-600" />
            <span>Aktives Zentrum</span>
          </button>
        </div>
      </div>

      {/* Error Banner if API lookup fails */}
      {errorMsg && (
        <div className="mx-6 mt-3 px-4 py-2.5 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between gap-3 text-xs text-red-900">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="font-medium underline hover:text-red-950"
          >
            Ausblenden
          </button>
        </div>
      )}

      {/* MAIN SCIENTIFIC WORKBENCH: Center 3D Viewport + Compact Right Data Inspector */}
      <main className="flex-1 flex flex-col gap-4 p-6 max-w-[1600px] w-full mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch min-h-[500px] flex-1">
          {/* Center/Left: Interactive 3D Molecular Viewport (7 columns on desktop) */}
          <div
            id="viewport"
            className="lg:col-span-7 xl:col-span-8 flex flex-col min-h-[460px]"
          >
            <MolecularViewport
              ref={viewportRef}
              protein={protein}
              loading={loadingProtein}
              coloringMode={coloringMode}
              onColoringModeChange={(m) => setColoringMode(m)}
              activeProbe={activeProbe}
              onProbeChange={setActiveProbe}
              onAskAuraAboutProbe={(probe) => {
                handleSendMessageToAura(
                  `Erkläre mir biochemisch die aktuell markierte Stelle ${probe.label} (Aminosäureposition ${probe.startResidue}–${probe.endResidue}) sowie die beteiligten funktionellen Gruppen und Sekundärstrukturen.`
                );
              }}
            />
          </div>

          {/* Right: Compact Data Inspector Panel for pLDDT, PAE Matrix & UniProt Features (5 columns on desktop) */}
          <div
            id="inspector"
            className="lg:col-span-5 xl:col-span-4 flex flex-col min-h-[460px] max-h-[600px] lg:max-h-none"
          >
            <DataInspectorPanel
              protein={protein}
              activeRange={
                activeProbe
                  ? {
                      start: activeProbe.startResidue,
                      end: activeProbe.endResidue,
                    }
                  : null
              }
              onSelectFeature={(start, end, label, autoExplain) => {
                viewportRef.current?.flyToResidues(start, end, label);
                if (autoExplain && protein) {
                  handleSendMessageToAura(
                    `Ich habe ${label} (Position AS ${start}–${end}) in ${protein.proteinName} ausgewählt. Erkläre mir detailliert, was an dieser Stelle biochemisch passiert und welche funktionellen Molekülgruppen beteiligt sind.`
                  );
                }
              }}
            />
          </div>
        </div>

        {/* Bottom Co-Pilot Interface: Aura Real-Time Gemini 3.8 Live Extended Thinking Director */}
        <div id="copilot">
          <AuraCopilotBar
            messages={messages}
            isThinking={isThinking}
            knowledgeLevel={knowledgeLevel}
            onKnowledgeLevelChange={setKnowledgeLevel}
            onSendMessage={(msg) => handleSendMessageToAura(msg)}
            liveState={liveState}
            activeLiveModel={activeLiveModel}
            liveDurationSec={liveDurationSec}
            isMicMuted={isMicMuted}
            onToggleLiveSession={handleToggleLiveSession}
            onToggleMicMute={handleToggleMicMute}
            visionEnabled={visionEnabled}
            onToggleVision={handleToggleVision}
            liveUserTranscript={liveUserTranscript}
            liveAuraTranscript={liveAuraTranscript}
            audioLevel={audioLevel}
            isAuraSpeakingLive={isAuraSpeakingLive}
            voiceEnabled={voiceEnabled}
            onVoiceEnabledChange={(enabled) => {
              setVoiceEnabled(enabled);
              if (
                !enabled &&
                typeof window !== 'undefined' &&
                'speechSynthesis' in window
              ) {
                window.speechSynthesis.cancel();
              }
            }}
          />
        </div>
      </main>

      {/* Clean Scientific Attribution Footer */}
      <footer className="px-6 py-3 bg-white border-t border-slate-200 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
        <div>
          AURA BioLab – Interaktiver AlphaFold-Co-Pilot · Echtzeit-Strukturdaten
          aus{' '}
          <a
            href="https://alphafold.ebi.ac.uk/"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-slate-800"
          >
            AlphaFold Protein Structure Database (EMBL-EBI / Google DeepMind)
          </a>{' '}
          &amp;{' '}
          <a
            href="https://www.uniprot.org/help/license"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-slate-800"
          >
            UniProtKB (CC BY 4.0 Lizenzbedingungen)
          </a>
        </div>
        <div className="font-mono text-[11px] text-slate-400">
          {activeLiveModel} · Full-Duplex WebSocket · 3Dmol.js WebGL
        </div>
      </footer>
    </div>
  );
}
