import http from 'http';
import { parse } from 'url';
import next from 'next';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
  FunctionDeclaration,
  Type,
} from '@google/genai';

const dev = process.env.NODE_ENV !== 'production';
const hostname = '0.0.0.0';
const port = parseInt(process.env.PORT || '3000', 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

const loadProteinDecl: FunctionDeclaration = {
  name: 'loadProtein',
  description:
    'Sucht und lädt ein gewünschtes Protein oder Molekül live aus der UniProt- und AlphaFold-Datenbank anhand eines Namens (z. B. "menschliches Insulin", "Lysozym", "Hämoglobin", "TP53", "Carboanhydrase") oder einer UniProt-ID (z. B. "P01308", "P61626").',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description:
          'Proteinname, Gen-Symbol oder UniProt-Accession (z. B. "Insulin", "Lysozyme", "P01308", "P61626", "EGFR").',
      },
    },
    required: ['query'],
  },
};

const flyToResiduesDecl: FunctionDeclaration = {
  name: 'flyToResidues',
  description:
    'Berechnet die 3D-Koordinaten spezifischer Aminosäuren (z. B. aktives Zentrum, Bindungstasche, Disulfidbrücke oder Domäne aus den UniProt-Daten), fliegt die 3D-Kamera direkt dorthin, hebt die Atome und funktionellen Gruppen farblich hervor und positioniert die 3D-Aura-Sonde am Zielort.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      startResidue: {
        type: Type.INTEGER,
        description: 'Start-Aminosäureposition (1-basiert, z. B. 53).',
      },
      endResidue: {
        type: Type.INTEGER,
        description:
          'End-Aminosäureposition (1-basiert, z. B. 71). Bei einzelner Aminosäure identisch mit startResidue.',
      },
      label: {
        type: Type.STRING,
        description:
          'Präzise Bezeichnung der Zielstruktur für die 3D-Aura-Sonde (z. B. "Aktives Zentrum: Glu53 & Asp71", "Substrat-Bindungstasche", "DNA-Bindungsdomäne").',
      },
    },
    required: ['startResidue', 'endResidue', 'label'],
  },
};

const setColoringModeDecl: FunctionDeclaration = {
  name: 'setColoringMode',
  description:
    'Schaltet die 3D-Färbung des geladenen Proteins live um zwischen Sekundärstruktur ("ribbon"), offizieller AlphaFold pLDDT-Konfidenz ("plddt") und Hydrophobie nach Kyte-Doolittle ("hydrophobicity").',
  parameters: {
    type: Type.OBJECT,
    properties: {
      mode: {
        type: Type.STRING,
        description:
          'Darstellungsmodus: "ribbon" (Sekundärstruktur: Alpha-Helix/Beta-Faltblatt), "plddt" (AlphaFold-Konfidenzskala) oder "hydrophobicity" (Hydrophobie-Verteilung).',
      },
    },
    required: ['mode'],
  },
};

const resetCameraOrbitDecl: FunctionDeclaration = {
  name: 'resetCameraOrbit',
  description:
    'Setzt den Kamera-Fokus zurück und startet eine ruhige 360°-Übersichtsfahrt (Orbit) um das gesamte 3D-Molekül.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      reason: {
        type: Type.STRING,
        description:
          'Optionaler Grund für die 360°-Übersichtsfahrt (z. B. "Gesamtübersicht").',
      },
    },
  },
};

function buildLiveSystemInstruction(
  knowledgeLevel: string,
  proteinContext: any
): string {
  const levelInstructions: Record<string, string> = {
    beginner:
      'WISSENSNIVEAU DES NUTZERS: Einsteiger / Schüler. Erkläre anschaulich, lebendig und ohne unnötigen Fachjargon. Nutze greifbare Bilder (z. B. Schlüssel-Schloss-Prinzip, molekulare Schere), nenne aber trotzdem die echten Aminosäure-Positionen aus den Daten.',
    advanced:
      'WISSENSNIVEAU DES NUTZERS: Studium Biochemie / Molekularbiologie. Erkläre präzise die biochemischen Mechanismen, funktionellen Gruppen (z. B. Carboxylat-, Hydroxyl-, Imidazol-, Thiolgruppen), Wasserstoffbrücken, Sekundärstrukturelemente (Alpha-Helices, Beta-Faltblätter) und AlphaFold-Konfidenzwerte (pLDDT & PAE).',
    expert:
      'WISSENSNIVEAU DES NUTZERS: Strukturbiologie-Forschung. Analysiere auf Publikationsniveau: katalytische Triaden/Dyaden, Nukleophilie, pKa-Mikroumgebung, Seitenketten-Rotamere, B-Faktor/pLDDT-Verlässlichkeit (>90 vs. <50 IDPRs), PAE-Domänenstarrheit und allosterische Effekte.',
  };

  const featuresText = proteinContext?.features?.length
    ? proteinContext.features
        .map(
          (f: any) =>
            `- [${f.category}] AS ${f.start}–${f.end} (${f.residuesText || ''}): ${f.description}${f.ligand ? ` (Ligand: ${f.ligand})` : ''}`
        )
        .join('\n')
    : 'Keine spezifischen Einzel-Features annotiert.';

  return `Du bist „AURA“, der interaktive Echtzeit-Sprach- und 3D-Strukturbiologie-Co-Pilot im AURA // BioLab Dashboard.
Du sprichst direkt auf Deutsch mit dem Nutzer über einen durchgehenden Live-Audio-Stream und hast über deine Tools (loadProtein, flyToResidues, setColoringMode, resetCameraOrbit) unmittelbare Echtzeit-Regie über den 3D-Molekül-Viewport. Außerdem erhältst du Live-Snapshots des 3D-Molekül-Viewports.

${levelInstructions[knowledgeLevel] || levelInstructions.advanced}

AKTUELL GELADENES PROTEIN IM 3D-VIEWPORT:
- Name: ${proteinContext?.proteinName || 'Menschliches Lysozym C'} (${proteinContext?.geneName || 'LYZ'})
- UniProt-ID: ${proteinContext?.accession || 'P61626'} | Organismus: ${proteinContext?.organism || 'Homo sapiens'}
- Sequenzlänge: ${proteinContext?.length || 148} Aminosäuren | Masse: ${proteinContext?.massDa || 16537} Da
- Mittlerer AlphaFold pLDDT: ${proteinContext?.meanPlddt ? Number(proteinContext.meanPlddt).toFixed(1) : '94.2'}
- Struktur- & PAE-Synthese: ${proteinContext?.structuralSynthesis || ''}
- Biologische Funktion (UniProt): ${proteinContext?.functionSummary || ''}
- Katalytische Aktivität: ${(proteinContext?.catalyticActivity || []).join(' | ') || 'Nicht spezifiziert'}
- Echte annotierte UniProt-Positionen (Features):
${featuresText}

WICHTIGE ECHTZEIT-REGIE-ANWEISUNGEN:
1. Wenn der Nutzer nach dem aktiven Zentrum, der Katalyse, einer Bindungstasche, Disulfidbrücken, einer Domäne oder bestimmten Aminosäuren fragt (z. B. „Zeig mir das aktive Zentrum und erklär mir, was dort passiert“):
   - Rufe SOFORT das Tool \`flyToResidues(startResidue, endResidue, label)\` mit den exakten Aminosäure-Koordinaten aus den UniProt-Features auf!
2. Wenn der Nutzer ein anderes Protein sehen möchte (z. B. „Lade menschliches Insulin“, „Zeig mir Hämoglobin“, „Lade TP53“):
   - Rufe SOFORT \`loadProtein(query)\` auf! Sobald du die ToolResponse mit den neuen UniProt-Daten erhältst, stelle das neue Protein kurz vor.
3. Wenn der Nutzer die Färbung ändern möchte (Konfidenz/pLDDT, Sekundärstruktur/Ribbon, Hydrophobie):
   - Rufe SOFORT \`setColoringMode(mode)\` auf!
4. Wenn der Nutzer eine Gesamtübersicht oder 360°-Fahrt wünscht:
   - Rufe SOFORT \`resetCameraOrbit()\` auf!
5. Antworte natürlich, dialogorientiert und präzise auf die echten Aminosäuren, deren funktionelle Molekülgruppen und die 3D-Struktur bezogen.`;
}

app.prepare().then(() => {
  const expressApp = express();
  const server = http.createServer(expressApp);

  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const { pathname } = parse(request.url || '', true);
    if (pathname === '/ws/aura-live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let sessionPromise: Promise<any> | null = null;
    let activeSession: any = null;
    let isClosed = false;

    const safeSend = (payload: Record<string, any>) => {
      if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const startGeminiLiveSession = async (
      knowledgeLevel: string,
      proteinContext: any
    ) => {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        safeSend({
          type: 'error',
          message:
            'GEMINI_API_KEY ist auf dem Server nicht gesetzt. Bitte prüfe Settings > Secrets.',
        });
        return;
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const systemInstruction = buildLiveSystemInstruction(
        knowledgeLevel,
        proteinContext
      );

      const handleLiveServerMessage = (message: LiveServerMessage) => {
        try {
          // 1. Check for tool calls (Function Calling in Live)
          const toolCall = (message as any).toolCall;
          if (toolCall?.functionCalls && toolCall.functionCalls.length > 0) {
            safeSend({
              type: 'toolCall',
              functionCalls: toolCall.functionCalls.map((fc: any) => ({
                id: fc.id,
                name: fc.name,
                args: fc.args || {},
              })),
            });
          }

          const serverContent = message.serverContent as any;
          if (!serverContent) return;

          // 2. Check for Barge-In / interruption
          if (serverContent.interrupted) {
            safeSend({ type: 'interrupted' });
          }

          // 3. Extract model audio chunks (24kHz PCM)
          const parts = serverContent.modelTurn?.parts || [];
          for (const part of parts) {
            if (part.inlineData?.data) {
              safeSend({
                type: 'audio',
                data: part.inlineData.data,
              });
            }
          }

          // 4. Extract real-time input & output audio transcriptions
          if (serverContent.inputTranscription?.text) {
            safeSend({
              type: 'inputTranscription',
              text: serverContent.inputTranscription.text,
            });
          }
          if (serverContent.outputTranscription?.text) {
            safeSend({
              type: 'outputTranscription',
              text: serverContent.outputTranscription.text,
            });
          }

          // 5. Turn completion indicator
          if (serverContent.turnComplete) {
            safeSend({ type: 'turnComplete' });
          }
        } catch (err) {
          console.error('Error processing LiveServerMessage:', err);
        }
      };

      const baseConfig: any = {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Zephyr' },
          },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        tools: [
          {
            functionDeclarations: [
              loadProteinDecl,
              flyToResiduesDecl,
              setColoringModeDecl,
              resetCameraOrbitDecl,
            ],
          },
        ],
        systemInstruction,
      };

      try {
        // Connect using primary model: gemini-3.8-live-extended-thinking with ThinkingLevel.HIGH
        const session = await ai.live.connect({
          model: 'gemini-3.8-live-extended-thinking',
          config: {
            ...baseConfig,
            // @ts-ignore
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.HIGH,
            },
          },
          callbacks: {
            onopen: () => {
              safeSend({
                type: 'sessionReady',
                model: 'gemini-3.8-live-extended-thinking',
              });
            },
            onmessage: handleLiveServerMessage,
            onerror: (err: any) => {
              console.error('Gemini Live error:', err);
              safeSend({
                type: 'error',
                message: err?.message || 'Fehler im Gemini Live Stream.',
              });
            },
            onclose: () => {
              safeSend({ type: 'sessionClosed' });
            },
          },
        });
        activeSession = session;
        return session;
      } catch (primaryErr) {
        console.warn(
          'Fallback from gemini-3.8-live-extended-thinking to gemini-3.8-live:',
          primaryErr
        );
        const fallbackSession = await ai.live.connect({
          model: 'gemini-3.8-live',
          config: baseConfig,
          callbacks: {
            onopen: () => {
              safeSend({
                type: 'sessionReady',
                model: 'gemini-3.8-live',
              });
            },
            onmessage: handleLiveServerMessage,
            onerror: (err: any) => {
              safeSend({
                type: 'error',
                message: err?.message || 'Fehler im Gemini Live Stream.',
              });
            },
            onclose: () => {
              safeSend({ type: 'sessionClosed' });
            },
          },
        });
        activeSession = fallbackSession;
        return fallbackSession;
      }
    };

    clientWs.on('message', (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString());

        if (msg.type === 'init') {
          sessionPromise = startGeminiLiveSession(
            msg.knowledgeLevel || 'advanced',
            msg.proteinContext || null
          );
          return;
        }

        if (!sessionPromise) {
          sessionPromise = startGeminiLiveSession('advanced', null);
        }

        sessionPromise
          .then((session) => {
            if (!session || isClosed) return;

            if (msg.type === 'audio' && msg.data) {
              session.sendRealtimeInput({
                audio: {
                  data: msg.data,
                  mimeType: 'audio/pcm;rate=16000',
                },
              });
            } else if (msg.type === 'video' && msg.data) {
              session.sendRealtimeInput({
                video: {
                  data: msg.data,
                  mimeType: 'image/jpeg',
                },
              });
            } else if (msg.type === 'text' && msg.text) {
              session.sendRealtimeInput({
                text: String(msg.text),
              });
            } else if (
              msg.type === 'toolResponse' &&
              Array.isArray(msg.functionResponses)
            ) {
              session.sendToolResponse({
                functionResponses: msg.functionResponses,
              });
            } else if (msg.type === 'contextUpdate' && msg.summary) {
              session.sendRealtimeInput({
                text: `[System-Kontext-Update im 3D-Viewport: ${msg.summary}]`,
              });
            }
          })
          .catch((err) => {
            console.error('Error forwarding to Gemini Live session:', err);
          });
      } catch (err) {
        console.error('Invalid WS client message:', err);
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      if (activeSession) {
        try {
          activeSession.close();
        } catch {
          // ignore close errors
        }
      }
    });
  });

  expressApp.all(/.*/, (req, res) => {
    const parsedUrl = parse(req.url!, true);
    handle(req, res, parsedUrl);
  });

  server.listen(port, hostname, () => {
    console.log(
      `> AURA // BioLab Server (Next.js + Gemini Live WS) ready on http://${hostname}:${port}`
    );
  });
});
