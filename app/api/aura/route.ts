import { FunctionDeclaration, GoogleGenAI, Type } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const loadProteinDecl: FunctionDeclaration = {
  name: 'loadProtein',
  description:
    'Sucht und lädt ein gewünschtes Protein oder Molekül live aus der UniProt- und AlphaFold-Datenbank anhand eines Namens (z. B. "menschliches Insulin", "Lysozym", "Hämoglobin", "TP53") oder einer UniProt-ID (z. B. "P01308", "P61626").',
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
        description: 'End-Aminosäureposition (1-basiert, z. B. 71). Bei einzelner Aminosäure identisch mit startResidue.',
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
        description: 'Optionaler Grund für die 360°-Übersichtsfahrt (z. B. "Gesamtübersicht").',
      },
    },
  },
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      message,
      knowledgeLevel = 'advanced',
      proteinContext,
      history = [],
    } = body;

    if (!message || typeof message !== 'string') {
      return NextResponse.json(
        { error: 'Bitte gib eine Frage oder einen Befehl für Aura ein.' },
        { status: 400 }
      );
    }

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

    const systemInstruction = `Du bist „AURA“, der interaktive KI-Strukturbiologie-Co-Pilot im AURA // BioLab Dashboard.
Du hast über deine Tool-Calls (loadProtein, flyToResidues, setColoringMode, resetCameraOrbit) direkte Echtzeit-Regie über den 3D-Molekül-Viewport.

${levelInstructions[knowledgeLevel] || levelInstructions.advanced}

AKTUELL GELADENES PROTEIN IM 3D-VIEWPORT:
- Name: ${proteinContext?.proteinName || 'Unbekannt'} (${proteinContext?.geneName || ''})
- UniProt-ID: ${proteinContext?.accession || 'Keine'} | Organismus: ${proteinContext?.organism || ''}
- Sequenzlänge: ${proteinContext?.length || 0} Aminosäuren | Masse: ${proteinContext?.massDa || 0} Da
- Mittlerer AlphaFold pLDDT: ${proteinContext?.meanPlddt ? Number(proteinContext.meanPlddt).toFixed(1) : 'N/A'}
- Struktur- & PAE-Synthese: ${proteinContext?.structuralSynthesis || ''}
- Biologische Funktion (UniProt): ${proteinContext?.functionSummary || ''}
- Katalytische Aktivität: ${(proteinContext?.catalyticActivity || []).join(' | ') || 'Nicht spezifiziert'}
- Echte annotierte UniProt-Positionen (Features):
${featuresText}

WICHTIGE REGIE-ANWEISUNGEN FÜR DEINE TOOL-CALLS & ANTWORTEN:
1. Wenn der Nutzer nach dem aktiven Zentrum, der Katalyse, einer Bindungstasche, Disulfidbrücken, einer Domäne oder bestimmten Aminosäuren fragt (z. B. „Zeig mir das aktive Zentrum und erklär mir, was dort passiert“):
   - Rufe ZWINGEND das Tool \`flyToResidues(startResidue, endResidue, label)\` mit den exakten Aminosäure-Koordinaten aus der obigen UniProt-Feature-Liste auf! (Wenn mehrere katalytische Reste nah beieinander liegen, z. B. AS 53 und AS 71 in Lysozym, wähle den Bereich startResidue=53, endResidue=71 oder die wichtigste katalytische Position).
2. Wenn der Nutzer ein anderes Protein sehen möchte (z. B. „Lade menschliches Insulin“, „Zeig mir Hämoglobin“, „Lade TP53“):
   - Rufe ZWINGEND \`loadProtein(query)\` auf!
3. Wenn der Nutzer die Färbung ändern möchte (Konfidenz/pLDDT, Sekundärstruktur/Ribbon, Hydrophobie):
   - Rufe ZWINGEND \`setColoringMode(mode)\` auf!
4. Wenn der Nutzer eine Gesamtübersicht oder 360°-Fahrt wünscht:
   - Rufe ZWINGEND \`resetCameraOrbit()\` auf!
5. Antworte NIEMALS generisch! Beziehe dich immer konkret auf die echten Aminosäuren, deren funktionelle Molekülgruppen (z. B. Carboxylgruppe von Glutamat/Aspartat, Thiolgruppe von Cystein, aromatische Ringe), die 3D-Sekundärstrukturen (Helices, Faltblätter) und die AlphaFold-pLDDT/PAE-Daten des aktuellen Proteins.
6. Halte deine Antwort prägnant, klar gegliedert und optimal sprechbar (ca. 3 bis 6 Sätze), da sie synchron per Sprachausgabe vorgelesen wird.`;

    const recentHistory = Array.isArray(history)
      ? history.slice(-6).map((m: any) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: String(m.content || '') }],
        }))
      : [];

    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: [
        ...recentHistory,
        {
          role: 'user',
          parts: [{ text: message }],
        },
      ],
      config: {
        systemInstruction,
        temperature: 0.4,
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
      },
    });

    const toolCalls = (response.functionCalls || []).map((fc) => ({
      name: fc.name,
      args: fc.args || {},
    }));

    let replyText = response.text?.trim() || '';

    // If the model emitted functionCalls first without accompanying explanation text,
    // request the synchronized scientific explanation immediately so voice & text play together with the 3D action.
    if (!replyText && toolCalls.length > 0) {
      const toolSummary = toolCalls
        .map((tc) => `${tc.name}(${JSON.stringify(tc.args)})`)
        .join(', ');

      const followUp = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: [
          ...recentHistory,
          {
            role: 'user',
            parts: [
              {
                text: `${message}\n\n[System-Info: Du hast soeben folgende 3D-Szene-Aktion ausgeführt: ${toolSummary}. Gib nun direkt die passende, auf das Wissensniveau abgestimmte biochemische und strukturbiologische Erklärung für den Nutzer auf Deutsch aus.]`,
              },
            ],
          },
        ],
        config: {
          systemInstruction,
          temperature: 0.4,
        },
      });

      replyText =
        followUp.text?.trim() ||
        'Ich habe die 3D-Ansicht entsprechend angepasst und die Zielregion im Molekül markiert.';
    }

    return NextResponse.json({
      reply: replyText,
      toolCalls,
    });
  } catch (error: any) {
    console.error('Aura API error:', error);
    return NextResponse.json(
      {
        error:
          error?.message ||
          'Fehler bei der Kommunikation mit dem Aura-Co-Piloten.',
      },
      { status: 500 }
    );
  }
}
