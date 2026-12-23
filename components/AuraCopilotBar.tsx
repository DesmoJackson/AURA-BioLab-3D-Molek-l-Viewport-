'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Send,
  ChevronUp,
  ChevronDown,
  Terminal,
  GraduationCap,
  Radio,
  Eye,
  PhoneOff,
} from 'lucide-react';

export type KnowledgeLevel = 'beginner' | 'advanced' | 'expert';

export interface AuraToolCallRecord {
  name: string;
  args: Record<string, any>;
}

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolCalls?: AuraToolCallRecord[];
  timestamp: string;
}

export type LiveConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error';

interface AuraCopilotBarProps {
  messages: ChatTurn[];
  isThinking: boolean;
  knowledgeLevel: KnowledgeLevel;
  onKnowledgeLevelChange: (level: KnowledgeLevel) => void;
  onSendMessage: (message: string) => void;
  // Gemini 3.8 Live Extended Thinking Props
  liveState: LiveConnectionState;
  activeLiveModel: string;
  liveDurationSec: number;
  isMicMuted: boolean;
  onToggleLiveSession: () => void;
  onToggleMicMute: () => void;
  visionEnabled: boolean;
  onToggleVision: () => void;
  liveUserTranscript: string;
  liveAuraTranscript: string;
  audioLevel: number; // 0 to 1
  isAuraSpeakingLive: boolean;
  // Fallback TTS controls when not in Live mode
  voiceEnabled: boolean;
  onVoiceEnabledChange: (enabled: boolean) => void;
}

const QUICK_PROMPTS = [
  'Zeig mir das aktive Zentrum und erklär mir, was dort passiert',
  'Welche funktionellen Molekülgruppen und Bindungstaschen gibt es?',
  'Schalte auf Hydrophobie-Färbung und erkläre die Faltung',
  'Lade menschliches Insulin',
  'Starte eine 360°-Übersichtsfahrt um das Molekül',
];

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function AuraCopilotBar({
  messages,
  isThinking,
  knowledgeLevel,
  onKnowledgeLevelChange,
  onSendMessage,
  liveState,
  activeLiveModel,
  liveDurationSec,
  isMicMuted,
  onToggleLiveSession,
  onToggleMicMute,
  visionEnabled,
  onToggleVision,
  liveUserTranscript,
  liveAuraTranscript,
  audioLevel,
  isAuraSpeakingLive,
  voiceEnabled,
  onVoiceEnabledChange,
}: AuraCopilotBarProps) {
  const [input, setInput] = useState('');
  const [expandedHistory, setExpandedHistory] = useState(false);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [
    messages,
    isThinking,
    expandedHistory,
    liveUserTranscript,
    liveAuraTranscript,
  ]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isThinking) return;
    onSendMessage(input.trim());
    setInput('');
  };

  const latestAssistantTurn = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant');

  const isLive = liveState === 'connected';
  const isConnecting = liveState === 'connecting';

  return (
    <section className="w-full bg-white/95 backdrop-blur-md border border-slate-200 rounded-xl shadow-xs overflow-hidden transition-all">
      {/* Top Co-Pilot Control Bar: Gemini 3.8 Live Extended Thinking Status, Vision, Knowledge Level */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-slate-50/90 border-b border-slate-200">
        {/* Left: Live Stream Primary Trigger & Telemetry */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onToggleLiveSession}
            disabled={isConnecting}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              isLive
                ? 'bg-red-600 hover:bg-red-700 text-white'
                : isConnecting
                  ? 'bg-slate-200 text-slate-600'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
            }`}
          >
            {isLive ? (
              <>
                <PhoneOff className="w-3.5 h-3.5" />
                <span>Live-Stream beenden ({formatDuration(liveDurationSec)})</span>
              </>
            ) : isConnecting ? (
              <>
                <Radio className="w-3.5 h-3.5 animate-spin" />
                <span>Verbinde Gemini Live…</span>
              </>
            ) : (
              <>
                <Radio className="w-3.5 h-3.5" />
                <span>AURA Live-Stream starten</span>
              </>
            )}
          </button>

          {/* Active Live Controls: Mic Mute, 1-FPS 3D Vision, Audio Level Bar */}
          {isLive ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onToggleMicMute}
                title={
                  isMicMuted
                    ? 'Mikrofon im Live-Stream aktivieren'
                    : 'Mikrofon vorübergehend stummschalten'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  isMicMuted
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                {isMicMuted ? (
                  <>
                    <MicOff className="w-3.5 h-3.5 text-amber-600" />
                    <span>Mikrofon Stumm</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5 text-emerald-600" />
                    <span>16kHz Live-Mic</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onToggleVision}
                title="Sendet 1 Frame pro Sekunde des 3D-Molekül-Viewports an Gemini Live"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  visionEnabled
                    ? 'bg-blue-50 border-blue-200 text-blue-800'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>3D-Vision (1 FPS): {visionEnabled ? 'Ein' : 'Aus'}</span>
              </button>

              {/* Real-time Audio Level Meter (5 bars) */}
              <div
                className="flex items-end gap-0.5 h-4 px-2 py-0.5 bg-white border border-slate-200 rounded"
                title="Echtzeit-Audio-Pegel (Full-Duplex 16kHz In / 24kHz Out)"
              >
                {[0.15, 0.3, 0.5, 0.7, 0.9].map((threshold, idx) => {
                  const active =
                    audioLevel >= threshold ||
                    (isAuraSpeakingLive && idx <= 2);
                  return (
                    <span
                      key={idx}
                      style={{ height: `${Math.max(4, (idx + 1) * 3)}px` }}
                      className={`w-1 rounded-xs transition-colors ${
                        active
                          ? isAuraSpeakingLive
                            ? 'bg-blue-600'
                            : 'bg-emerald-600'
                          : 'bg-slate-200'
                      }`}
                    />
                  );
                })}
                <span className="ml-1.5 text-[11px] font-mono text-slate-600">
                  {isAuraSpeakingLive
                    ? 'Aura spricht (Barge-in bereit)'
                    : 'Hört in Echtzeit zu'}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <span className="font-mono text-[11px] text-slate-500">
                Modell: {activeLiveModel}
              </span>
              <span aria-hidden="true">·</span>
              <span>Full-Duplex Sprachdialog &amp; 3D-Kamerasteuerung</span>
            </div>
          )}
        </div>

        {/* Right: Knowledge Level Switcher & History Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-slate-200/70 p-0.5 rounded-lg">
            <span className="px-2 text-[11px] font-medium text-slate-600 hidden sm:inline-flex items-center gap-1">
              <GraduationCap className="w-3.5 h-3.5 text-slate-500" />
              <span>Niveau:</span>
            </span>
            <button
              type="button"
              onClick={() => onKnowledgeLevelChange('beginner')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                knowledgeLevel === 'beginner'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Einsteiger
            </button>
            <button
              type="button"
              onClick={() => onKnowledgeLevelChange('advanced')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                knowledgeLevel === 'advanced'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Studium / Biochemie
            </button>
            <button
              type="button"
              onClick={() => onKnowledgeLevelChange('expert')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                knowledgeLevel === 'expert'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Forschung
            </button>
          </div>

          {!isLive && (
            <button
              type="button"
              onClick={() => onVoiceEnabledChange(!voiceEnabled)}
              title="Browser-Sprachausgabe im Text-Modus"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                voiceEnabled
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {voiceEnabled ? (
                <>
                  <Volume2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>TTS Ein</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                  <span>Stumm</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setExpandedHistory((prev) => !prev)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <span>Verlauf ({messages.length})</span>
            {expandedHistory ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Real-Time Streaming Transcription Banner (Visible when Live is active and speaking/listening) */}
      {isLive && (liveUserTranscript || liveAuraTranscript) && (
        <div className="px-4 py-2 bg-emerald-50/60 border-b border-emerald-200/80 space-y-1 text-xs">
          {liveUserTranscript && (
            <div className="flex items-baseline gap-2 text-slate-700">
              <span className="font-mono text-[11px] font-semibold text-emerald-800 shrink-0">
                Live-Transkript (Du):
              </span>
              <span className="italic">{liveUserTranscript}</span>
            </div>
          )}
          {liveAuraTranscript && (
            <div className="flex items-baseline gap-2 text-slate-900">
              <span className="font-mono text-[11px] font-semibold text-blue-700 shrink-0">
                Live-Transkript (Aura):
              </span>
              <span>{liveAuraTranscript}</span>
            </div>
          )}
        </div>
      )}

      {/* Active Response / Expandable Dialogue Stream */}
      <div
        className={`px-4 py-3 bg-white border-b border-slate-100 transition-all overflow-y-auto ${
          expandedHistory ? 'max-h-64 space-y-3' : 'max-h-36'
        }`}
      >
        {expandedHistory ? (
          messages.map((turn) => (
            <div
              key={turn.id}
              className={`p-3 rounded-lg text-xs leading-relaxed ${
                turn.role === 'user'
                  ? 'bg-slate-100 text-slate-800 ml-8'
                  : 'bg-blue-50/50 border border-blue-100 text-slate-800 mr-4'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 mb-1">
                <span className="font-semibold text-slate-700">
                  {turn.role === 'user' ? 'Du' : 'AURA // Co-Pilot'}
                </span>
                <span>{turn.timestamp}</span>
              </div>
              {turn.toolCalls && turn.toolCalls.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 mb-2">
                  {turn.toolCalls.map((tc, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded"
                    >
                      <Terminal className="w-3 h-3 text-emerald-600" />
                      <span>
                        {tc.name}(
                        {Object.entries(tc.args)
                          .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
                          .join(', ')}
                        )
                      </span>
                    </span>
                  ))}
                </div>
              )}
              <p className="whitespace-pre-line">{turn.content}</p>
            </div>
          ))
        ) : latestAssistantTurn ? (
          <div className="space-y-1.5">
            {latestAssistantTurn.toolCalls &&
              latestAssistantTurn.toolCalls.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-emerald-800">
                  <Terminal className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Ausgeführte 3D-Steuerung:</span>
                  {latestAssistantTurn.toolCalls.map((tc, idx) => (
                    <span
                      key={idx}
                      className="font-semibold text-slate-900 underline decoration-emerald-400"
                    >
                      {tc.name}(
                      {Object.values(tc.args)
                        .map((v) => JSON.stringify(v))
                        .join(', ')}
                      )
                    </span>
                  ))}
                </div>
              )}
            <p className="text-sm text-slate-800 leading-relaxed">
              {isThinking
                ? 'Aura analysiert UniProt-Features und berechnet 3D-Kamerapfad…'
                : latestAssistantTurn.content}
            </p>
          </div>
        ) : (
          <p className="text-sm text-slate-600">
            Starte oben den **AURA Live-Stream** für ein durchgehendes
            Echtzeit-Gespräch mit `gemini-3.8-live-extended-thinking` oder nutze
            direkt die Text- und Schnellbefehle.
          </p>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Parallel Quick-Suggestion Prompts & Text Input Bar */}
      <div className="p-3 bg-slate-50/60 space-y-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={isThinking}
              onClick={() => onSendMessage(prompt)}
              className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white hover:bg-blue-50 hover:text-blue-700 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              isLive
                ? 'Live-Stream aktiv – sprich einfach frei ins Mikrofon oder tippe hier parallel eine Frage ein…'
                : 'Frage Aura z. B.: „Zeig mir das aktive Zentrum und erklär mir, was dort passiert“ oder starte oben den Live-Stream…'
            }
            disabled={isThinking}
            className="flex-1 px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
          />

          <button
            type="submit"
            disabled={isThinking || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Senden</span>
          </button>
        </form>
      </div>
    </section>
  );
}
