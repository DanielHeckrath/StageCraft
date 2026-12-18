(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});

  StageCraft.createEmptyProject = function createEmptyProject(title) {
    const firstSceneId = 'scn_1';
    const firstBeatId = 'beat_1';
    return {
      version: 1,
      title: title || 'Untitled Production',
      updatedAt: new Date().toISOString(),
      stage: {
        width: 12,
        depth: 8,
        unit: 'm',
        showZones: true,
        showPaths: true,
        flipStageLR: false
      },
      actors: [],
      characters: [],
      availabilityDates: [],
      availability: {},
      readingSessions: [],
      rehearsalPlan: StageCraft.createDefaultRehearsalPlan(),
      scenes: [
        {
          id: firstSceneId,
          title: 'Act I, Scene 1',
          summary: '',
          durationMin: 20,
          characterIds: [],
          fixedProps: [],
          beats: [
            {
              id: firstBeatId,
              title: 'Opening Tableau',
              voiceCue: 'Curtain rises',
              lightCue: 'LX 1 — Preset',
              durationMs: 1200,
              notes: '',
              characters: {},
              mobileProps: {}
            }
          ]
        }
      ],
      notes: [],
      script: {
        filename: '',
        text: ''
      }
    };
  };

  StageCraft.createDemoProject = function createDemoProject() {
    const today = new Date();
    function isoOffset(days) {
      const d = new Date(today);
      d.setDate(d.getDate() + days);
      return d.toISOString().slice(0, 10);
    }

    const dates = [
      { id: 'dt_1', date: isoOffset(2), time: '18:30', label: 'Tue Evening Read' },
      { id: 'dt_2', date: isoOffset(4), time: '18:30', label: 'Thu Evening Read' },
      { id: 'dt_3', date: isoOffset(6), time: '14:00', label: 'Sat Afternoon Read' },
      { id: 'dt_4', date: isoOffset(9), time: '18:30', label: 'Tue Week 2' },
      { id: 'dt_5', date: isoOffset(11), time: '18:30', label: 'Thu Week 2' },
      { id: 'dt_6', date: isoOffset(13), time: '11:00', label: 'Sat Morning' }
    ];

    const demoProject = {
      version: 1,
      title: 'The Glass Conservatory',
      updatedAt: new Date().toISOString(),
      stage: {
        width: 12,
        depth: 8,
        unit: 'm',
        showZones: true,
        showPaths: true,
        flipStageLR: false
      },
      actors: [
        { id: 'act_1', name: 'Elena Vance' },
        { id: 'act_2', name: 'David Kim' },
        { id: 'act_3', name: 'Nadia Okafor' },
        { id: 'act_4', name: 'Tomás Rivera' },
        { id: 'act_5', name: 'Samira Patel' }
      ],
      characters: [
        { id: 'chr_clara', name: 'Clara', color: '#e85d75', actorId: 'act_1' },
        { id: 'chr_julian', name: 'Julian', color: '#4da6ff', actorId: 'act_2' },
        { id: 'chr_helena', name: 'Helena', color: '#f0a830', actorId: 'act_3' },
        { id: 'chr_marcus', name: 'Marcus', color: '#45c486', actorId: 'act_4' },
        { id: 'chr_victor', name: 'Victor', color: '#b37aff', actorId: 'act_5' }
      ],
      availabilityDates: dates,
      availability: {
        act_1: { dt_1: 'available', dt_2: 'available', dt_3: 'available', dt_4: 'maybe', dt_5: 'available', dt_6: 'available' },
        act_2: { dt_1: 'available', dt_2: 'unavailable', dt_3: 'available', dt_4: 'available', dt_5: 'available', dt_6: 'available' },
        act_3: { dt_1: 'available', dt_2: 'available', dt_3: 'available', dt_4: 'available', dt_5: 'unavailable', dt_6: 'available' },
        act_4: { dt_1: 'unavailable', dt_2: 'available', dt_3: 'available', dt_4: 'available', dt_5: 'available', dt_6: 'maybe' },
        act_5: { dt_1: 'available', dt_2: 'available', dt_3: 'unavailable', dt_4: 'available', dt_5: 'available', dt_6: 'available' }
      },
      readingSessions: [
        {
          id: 'ses_1',
          dateId: 'dt_1',
          type: 'table_read',
          title: 'Act I Table Read (Conservatory)',
          sceneIds: ['scn_1'],
          completedSceneIds: ['scn_1']
        },
        {
          id: 'ses_2',
          dateId: 'dt_4',
          type: 'blocking',
          title: 'Act II Confrontation Blocking',
          sceneIds: ['scn_3'],
          completedSceneIds: []
        }
      ],
      rehearsalPlan: StageCraft.createDefaultRehearsalPlan(),
      scenes: [
        {
          id: 'scn_1',
          title: 'Act I, Scene 1 — Morning in the Conservatory',
          summary: 'Clara tends the orchids before Julian delivers the telegram.',
          durationMin: 20,
          characterIds: ['chr_clara', 'chr_julian', 'chr_helena'],
          fixedProps: [
            { id: 'fp_1', label: 'Glass Archway', shape: 'arch', x: 6, y: 0.7, width: 3.0, height: 0.9, rotation: 0, color: '#3b5f6e', locked: false },
            { id: 'fp_2', label: 'Worktable', shape: 'rect', x: 3.0, y: 3.4, width: 2.2, height: 1.0, rotation: -8, color: '#8b6f47', locked: false },
            { id: 'fp_3', label: 'Fountain Basin', shape: 'ellipse', x: 8.8, y: 4.5, width: 2.0, height: 1.5, rotation: 0, color: '#475569', locked: false },
            { id: 'fp_4', label: 'Planter Bench', shape: 'lshape', x: 1.6, y: 6.2, width: 1.8, height: 1.4, rotation: 0, color: '#4d6b53', locked: false }
          ],
          beats: [
            {
              id: 'b_1_1',
              title: 'Lights Up — Orchid Tending',
              voiceCue: 'FX: Distant morning chimes',
              lightCue: 'LX 101 — Warm Dawn Wash',
              durationMs: 1200,
              notes: 'Clara begins at the worktable facing Upstage.',
              characters: {
                chr_clara: { x: 3.2, y: 4.5, walkAngle: 180, lookAngle: 180 },
                chr_helena: { x: 8.2, y: 5.7, walkAngle: 290, lookAngle: 270 }
              },
              mobileProps: {
                mp_1: { label: 'Orchid Basket', icon: 'flower', x: 3.0, y: 3.4, rotation: 0, color: '#45c486', size: 0.55 },
                mp_2: { label: 'Garden Chair', icon: 'chair', x: 7.4, y: 5.9, rotation: 25, color: '#e8a838', size: 0.55 }
              }
            },
            {
              id: 'b_1_2',
              title: 'Julian Enters with Telegram',
              voiceCue: '"Clara, the post arrived early."',
              lightCue: 'LX 102 — Archway Key Up',
              durationMs: 1400,
              notes: 'Julian enters through UC Archway, crosses toward Center.',
              characters: {
                chr_clara: { x: 4.3, y: 4.2, walkAngle: 45, lookAngle: 130 },
                chr_julian: { x: 6.0, y: 2.2, walkAngle: 180, lookAngle: 215 },
                chr_helena: { x: 7.5, y: 5.5, walkAngle: 315, lookAngle: 330 }
              },
              mobileProps: {
                mp_1: { label: 'Orchid Basket', icon: 'flower', x: 3.0, y: 3.4, rotation: 0, color: '#45c486', size: 0.55 },
                mp_2: { label: 'Garden Chair', icon: 'chair', x: 7.4, y: 5.9, rotation: 25, color: '#e8a838', size: 0.55 },
                mp_3: { label: 'Telegram', icon: 'letter', x: 5.8, y: 2.5, rotation: -12, color: '#4da6ff', size: 0.45 }
              }
            },
            {
              id: 'b_1_3',
              title: 'Reading the News Downstage',
              voiceCue: '"Wait — read that line again."',
              lightCue: 'LX 103 — Tight Center Special',
              durationMs: 1500,
              notes: 'Clara moves Downstage Center while reading; Julian follows cautiously.',
              characters: {
                chr_clara: { x: 5.5, y: 6.1, walkAngle: 0, lookAngle: 0 },
                chr_julian: { x: 6.6, y: 4.4, walkAngle: 20, lookAngle: 205 },
                chr_helena: { x: 8.6, y: 5.9, walkAngle: 270, lookAngle: 275 }
              },
              mobileProps: {
                mp_1: { label: 'Orchid Basket', icon: 'flower', x: 3.0, y: 3.4, rotation: 0, color: '#45c486', size: 0.55 },
                mp_2: { label: 'Garden Chair', icon: 'chair', x: 7.4, y: 5.9, rotation: 25, color: '#e8a838', size: 0.55 },
                mp_3: { label: 'Telegram', icon: 'letter', x: 5.6, y: 6.4, rotation: 8, color: '#4da6ff', size: 0.45 }
              }
            },
            {
              id: 'b_1_4',
              title: 'Helena Intervenes',
              voiceCue: '"Nobody leaves until evening."',
              lightCue: 'LX 104 — Cool Side Fill + Blackout Prep',
              durationMs: 1300,
              notes: 'Helena steps in between Clara and Julian.',
              characters: {
                chr_clara: { x: 4.8, y: 6.3, walkAngle: 250, lookAngle: 65 },
                chr_julian: { x: 7.4, y: 4.1, walkAngle: 120, lookAngle: 210 },
                chr_helena: { x: 6.3, y: 5.4, walkAngle: 300, lookAngle: 250 }
              },
              mobileProps: {
                mp_1: { label: 'Orchid Basket', icon: 'flower', x: 3.0, y: 3.4, rotation: 0, color: '#45c486', size: 0.55 },
                mp_2: { label: 'Garden Chair', icon: 'chair', x: 7.4, y: 5.9, rotation: 25, color: '#e8a838', size: 0.55 },
                mp_3: { label: 'Telegram', icon: 'letter', x: 3.4, y: 3.5, rotation: 15, color: '#4da6ff', size: 0.45 }
              }
            }
          ]
        },
        {
          id: 'scn_2',
          title: 'Act I, Scene 2 — The Clockmaker’s Study',
          summary: 'Marcus inspects the brass ledger as Clara arrives.',
          durationMin: 15,
          characterIds: ['chr_clara', 'chr_marcus', 'chr_helena'],
          fixedProps: [
            { id: 'fp_2_1', label: 'Study Desk', shape: 'rect', x: 6.0, y: 3.0, width: 2.6, height: 1.2, rotation: 0, color: '#7c5c46', locked: false },
            { id: 'fp_2_2', label: 'Corner Pillar', shape: 'triangle', x: 1.8, y: 1.5, width: 1.4, height: 1.4, rotation: 0, color: '#475569', locked: false },
            { id: 'fp_2_3', label: 'Back Partition', shape: 'line', x: 6.0, y: 1.0, width: 6.5, height: 0.3, rotation: 0, color: '#64748b', locked: false }
          ],
          beats: [
            {
              id: 'b_2_1',
              title: 'Marcus at the Desk',
              voiceCue: 'SFX: Clock chimes 4 PM',
              lightCue: 'LX 201 — Amber Desk Lamp',
              durationMs: 1100,
              notes: 'Marcus examines the clock and ledger.',
              characters: {
                chr_marcus: { x: 6.0, y: 2.1, walkAngle: 0, lookAngle: 0 }
              },
              mobileProps: {
                mp_2_1: { label: 'Brass Clock', icon: 'clock', x: 6.7, y: 2.9, rotation: 0, color: '#f0a830', size: 0.5 },
                mp_2_2: { label: 'Desk Lamp', icon: 'lamp', x: 5.1, y: 2.8, rotation: 0, color: '#ffd166', size: 0.5 },
                mp_2_3: { label: 'Ledger', icon: 'book', x: 6.0, y: 3.1, rotation: 5, color: '#8b6f47', size: 0.5 }
              }
            },
            {
              id: 'b_2_2',
              title: 'Clara Confronts Marcus',
              voiceCue: '"You kept the duplicate key?"',
              lightCue: 'LX 202 — Full Study Wash',
              durationMs: 1300,
              notes: 'Clara enters from Downstage Left; Helena watches from Stage Right.',
              characters: {
                chr_marcus: { x: 6.8, y: 3.9, walkAngle: 220, lookAngle: 245 },
                chr_clara: { x: 3.8, y: 5.2, walkAngle: 60, lookAngle: 65 },
                chr_helena: { x: 9.6, y: 4.5, walkAngle: 270, lookAngle: 260 }
              },
              mobileProps: {
                mp_2_1: { label: 'Brass Clock', icon: 'clock', x: 6.7, y: 2.9, rotation: 0, color: '#f0a830', size: 0.5 },
                mp_2_2: { label: 'Desk Lamp', icon: 'lamp', x: 5.1, y: 2.8, rotation: 0, color: '#ffd166', size: 0.5 },
                mp_2_3: { label: 'Desk Key', icon: 'key', x: 6.1, y: 3.2, rotation: 40, color: '#45c486', size: 0.45 }
              }
            },
            {
              id: 'b_2_3',
              title: 'The Exchange',
              voiceCue: '"Take it before midnight."',
              lightCue: 'LX 203 — Dusk Fade',
              durationMs: 1200,
              notes: 'Marcus crosses to Clara; key passes between them.',
              characters: {
                chr_marcus: { x: 5.1, y: 4.8, walkAngle: 240, lookAngle: 250 },
                chr_clara: { x: 4.2, y: 5.1, walkAngle: 340, lookAngle: 75 },
                chr_helena: { x: 9.0, y: 5.5, walkAngle: 250, lookAngle: 265 }
              },
              mobileProps: {
                mp_2_1: { label: 'Brass Clock', icon: 'clock', x: 6.7, y: 2.9, rotation: 0, color: '#f0a830', size: 0.5 },
                mp_2_2: { label: 'Desk Lamp', icon: 'lamp', x: 5.1, y: 2.8, rotation: 0, color: '#ffd166', size: 0.5 },
                mp_2_3: { label: 'Desk Key', icon: 'key', x: 4.6, y: 4.9, rotation: 15, color: '#45c486', size: 0.45 }
              }
            }
          ]
        },
        {
          id: 'scn_3',
          title: 'Act II, Scene 1 — Midnight Storm',
          summary: 'Victor confronts Julian and Marcus while Clara secures the suitcase.',
          durationMin: 25,
          characterIds: ['chr_clara', 'chr_julian', 'chr_marcus', 'chr_victor'],
          fixedProps: [
            { id: 'fp_3_1', label: 'Grand Staircase', shape: 'rect', x: 6.0, y: 1.2, width: 4.2, height: 1.4, rotation: 0, color: '#6b4c6e', locked: false },
            { id: 'fp_3_2', label: 'Center Rug', shape: 'ellipse', x: 6.0, y: 4.5, width: 4.6, height: 2.8, rotation: 0, color: '#8a524a', locked: true }
          ],
          beats: [
            {
              id: 'b_3_1',
              title: 'Storm Stand-Off',
              voiceCue: 'SFX: Thunder crack',
              lightCue: 'LX 301 — Storm Blue + Strobe Flash',
              durationMs: 1200,
              notes: 'Victor holds Upstage Center; others form a triangle Downstage.',
              characters: {
                chr_victor: { x: 6.0, y: 2.4, walkAngle: 0, lookAngle: 0 },
                chr_julian: { x: 3.4, y: 4.9, walkAngle: 45, lookAngle: 35 },
                chr_marcus: { x: 8.6, y: 4.9, walkAngle: 315, lookAngle: 325 },
                chr_clara: { x: 6.0, y: 6.4, walkAngle: 180, lookAngle: 180 }
              },
              mobileProps: {
                mp_3_1: { label: 'Leather Suitcase', icon: 'suitcase', x: 5.3, y: 6.6, rotation: -10, color: '#e85d75', size: 0.55 },
                mp_3_2: { label: 'Storm Candle', icon: 'candle', x: 6.0, y: 4.3, rotation: 0, color: '#ffd166', size: 0.5 }
              }
            },
            {
              id: 'b_3_2',
              title: 'Victor Descends',
              voiceCue: '"Put the suitcase down, Clara."',
              lightCue: 'LX 302 — Followspot on Victor',
              durationMs: 1500,
              notes: 'Victor steps onto the center rug; Julian moves to intercept.',
              characters: {
                chr_victor: { x: 6.0, y: 4.0, walkAngle: 0, lookAngle: 0 },
                chr_julian: { x: 4.8, y: 4.5, walkAngle: 75, lookAngle: 70 },
                chr_marcus: { x: 7.8, y: 5.4, walkAngle: 280, lookAngle: 295 },
                chr_clara: { x: 4.0, y: 6.6, walkAngle: 260, lookAngle: 40 }
              },
              mobileProps: {
                mp_3_1: { label: 'Leather Suitcase', icon: 'suitcase', x: 3.6, y: 6.7, rotation: -20, color: '#e85d75', size: 0.55 },
                mp_3_2: { label: 'Storm Candle', icon: 'candle', x: 6.4, y: 4.3, rotation: 0, color: '#ffd166', size: 0.5 }
              }
            },
            {
              id: 'b_3_3',
              title: 'Blackout Escape',
              voiceCue: '"Now!" (Candle blown out)',
              lightCue: 'LX 303 — Snap Blackout',
              durationMs: 1000,
              notes: 'Clara exits DL with suitcase; Victor turns toward DL.',
              characters: {
                chr_victor: { x: 5.5, y: 4.8, walkAngle: 225, lookAngle: 225 },
                chr_julian: { x: 6.2, y: 4.2, walkAngle: 150, lookAngle: 215 },
                chr_marcus: { x: 7.4, y: 5.8, walkAngle: 255, lookAngle: 255 },
                chr_clara: { x: 1.5, y: 6.9, walkAngle: 265, lookAngle: 95 }
              },
              mobileProps: {
                mp_3_1: { label: 'Leather Suitcase', icon: 'suitcase', x: 1.2, y: 6.9, rotation: 0, color: '#e85d75', size: 0.55 },
                mp_3_2: { label: 'Storm Candle', icon: 'candle', x: 6.4, y: 4.3, rotation: 0, color: '#64748b', size: 0.5 }
              }
            }
          ]
        }
      ],
      notes: [
        {
          id: 'note_1',
          title: 'Scene 1 Pacing & Sightlines',
          category: 'Blocking',
          sceneId: 'scn_1',
          updatedAt: new Date(Date.now() - 3600000 * 5).toISOString(),
          content: '- [ ] Remind Helena to stay clear of the fountain mask on Beat 2\n- [ ] Clara needs 2 extra counts before crossing Downstage on Beat 3\n- [x] Test telegram envelope size from back row'
        },
        {
          id: 'note_2',
          title: 'LX 103 & Storm Strobe Timing',
          category: 'Lighting',
          sceneId: 'scn_3',
          updatedAt: new Date(Date.now() - 3600000 * 2).toISOString(),
          content: '- LX 301 thunder flash must fire 0.5s *after* SFX peak.\n- Check spill onto Grand Staircase during LX 303 snap blackout.'
        },
        {
          id: 'note_3',
          title: 'Character Motivation — Act II',
          category: 'Acting',
          sceneId: 'scn_3',
          updatedAt: new Date(Date.now() - 3600000).toISOString(),
          content: 'Victor should keep stillness until "Put the suitcase down, Clara" — the contrast makes his descent down the steps much sharper.'
        }
      ],
      script: {
        filename: 'the-glass-conservatory.fountain',
        text: [
          'Title: THE GLASS CONSERVATORY',
          'Credit: A Three-Scene Stage Play',
          'Author: StageCraft Ensemble',
          'Draft date: Rehearsal Draft',
          '',
          '# Act I',
          '',
          '## Scene 1 — Morning in the Conservatory',
          '',
          'INT. THE GLASS CONSERVATORY - MORNING',
          '',
          'Sunlight filters through tall ironwork panes. **CLARA** tends an orchid basket at the worktable while **HELENA** rests near the stone fountain.',
          '',
          'CLARA',
          '(quietly, pruning a stem)',
          'If the frost holds another night, we lose the *white dendrobium* before Friday.',
          '',
          'HELENA',
          'You worry over roots while the house itself is **shifting**. Listen — the garden gate.',
          '',
          'JULIAN enters swiftly through the Glass Archway, holding a sealed blue telegram.',
          '',
          'JULIAN',
          '(breathless)',
          'Clara, the post arrived early. From the harbor master.',
          '',
          'CLARA',
          'Give it here.',
          '',
          'Clara crosses Downstage Center, tearing the wax seal open in the morning light.',
          '',
          'CLARA (CONT\'D)',
          '(reading aloud, stunned)',
          'Wait — _read that line again_. The steamer docked at dawn?',
          '',
          'HELENA',
          '(rising firmly, stepping between them)',
          'Nobody leaves until evening. Not until we know who sent for **Victor**.',
          '',
          '> FADE OUT.',
          '',
          '## Scene 2 — The Clockmaker\'s Study',
          '',
          'INT. CLOCKMAKER\'S STUDY - LATE AFTERNOON',
          '',
          'A brass wall clock chimes four. **MARCUS** stands over the mahogany study desk, comparing the brass clockwork against a thick leather ledger.',
          '',
          'MARCUS',
          '(muttering to himself)',
          'Four minutes lost since Tuesday. Impossible.',
          '',
          'Clara enters briskly from Downstage Left. Helena lingers by the Stage Right doorway, watching.',
          '',
          'CLARA',
          'You kept the duplicate key? All winter you let us search the greenhouse!',
          '',
          'MARCUS',
          '(turning sharply)',
          'I kept it so **Victor** would not burn what was inside the cabinet.',
          '',
          'Marcus crosses Downstage toward Clara and presses the brass key into her palm.',
          '',
          'MARCUS (CONT\'D)',
          'Take it before midnight. Hide the ledger before the storm breaks.',
          '',
          '> CUT TO:',
          '',
          '# Act II',
          '',
          '## Scene 1 — Midnight Storm',
          '',
          'INT. MAIN HALL / GRAND STAIRCASE - MIDNIGHT',
          '',
          'Thunder cracks outside. Blue storm light flashes across the Grand Staircase. **VICTOR** stands motionless at the top landing while **JULIAN**, **MARCUS**, and **CLARA** hold the floor below.',
          '',
          'VICTOR',
          '(cold, deliberate)',
          'An interesting gathering for midnight. And someone has packed for travel.',
          '',
          'Victor descends onto the center rug. Julian steps forward to block his path.',
          '',
          'VICTOR (CONT\'D)',
          'Put the suitcase down, **Clara**. You are not boarding the morning boat.',
          '',
          'CLARA',
          '(backing toward Downstage Left, clutching the suitcase)',
          'Julian — the candle!',
          '',
          'JULIAN',
          'Now!',
          '',
          'Julian blows out the storm candle. **Total darkness** as Clara slips out Downstage Left. [[Hold 2 seconds in blackout before scene shift]]'
        ].join('\n')
      }
    };

    // Pre-link demo beats to parsed Fountain cue elements
    if (StageCraft.Fountain && typeof StageCraft.Fountain.parse === 'function') {
      const parsed = StageCraft.Fountain.parse(demoProject.script.text);
      const findId = function (substr) {
        const hit = parsed.cueableElements.find(function (el) {
          return (el.rawText || el.text || '').indexOf(substr) !== -1;
        });
        return hit ? hit.id : '';
      };
      const linkMap = {
        b_1_1: findId('Sunlight filters through tall ironwork panes'),
        b_1_2: findId('Clara, the post arrived early'),
        b_1_3: findId('read that line again'),
        b_1_4: findId('Nobody leaves until evening'),
        b_2_1: findId('brass wall clock chimes four'),
        b_2_2: findId('You kept the duplicate key'),
        b_2_3: findId('Take it before midnight'),
        b_3_1: findId('Thunder cracks outside'),
        b_3_2: findId('Put the suitcase down'),
        b_3_3: findId('Now!')
      };
      demoProject.scenes.forEach(function (sc) {
        sc.beats.forEach(function (b) {
          if (linkMap[b.id]) b.scriptCueId = linkMap[b.id];
        });
      });
    }

    return demoProject;
  };
})(window);
