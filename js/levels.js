// Level data.
// Map legend:
//   .  grass            #  rock          T  tree         ~  water (bridges only)
//   c  coin on grass    A  start station B  goal station
//   Fixed (locked) track:  -  straight E-W   |  straight N-S   +  crossing
//                          1  curve N-E  2  curve E-S  3  curve S-W  4  curve W-N
//   O  tunnel portal (paired in `tunnels`)   Y  switch (configured in `switches`)
// start: direction the train leaves the start station (N/E/S/W)
// goal:  side of the goal station the train must come in from (N/E/S/W)
// inv:   pieces the player may place
// tunnels:  [[[x, y, side], [x, y, side]], ...] side = the open side of each portal.
//           A train entering portal 1 through its open side leaves portal 2 through its open side.
// switches: [{ at: [x, y], stem, a, b }] a train entering from the stem goes to a, then b, then a ...
//           a train entering from a or b always leaves through the stem.
//           merge: true = only used to join two tracks; drawn without the direction arrow.
const LEVELS = [
  {
    name: 'Första resan',
    tip: 'Klicka på rutorna för att lägga raka spår. Tryck sedan på Kör!',
    map: [
      '......',
      'A.c.cB',
      '......',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 4, curve: 0, cross: 0 },
  },
  {
    name: 'Runt hörnet',
    tip: 'Kurvor svänger tåget. Klicka på en lagd bit för att vrida den.',
    map: [
      'A..c..',
      '####..',
      '....c.',
      '.....B',
    ],
    start: 'E', goal: 'N',
    inv: { straight: 4, curve: 3, cross: 0 },
  },
  {
    name: 'Slalom',
    tip: 'Träd och stenar står i vägen. Hitta en väg runt dem.',
    map: [
      '..T....',
      'A..T.c.',
      '..T..T.',
      'c...T..',
      '###...B',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 4, curve: 12, cross: 0 },
  },
  {
    name: 'Över bron',
    tip: 'På vatten kan du bara bygga raka broar.',
    map: [
      '...~...',
      'A..~..B',
      '.c.~.c.',
      '...~...',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 3, curve: 4, cross: 0 },
  },
  {
    name: 'Färdiga spår',
    tip: 'Grå spår är låsta. Använd dem för att spara bitar.',
    map: [
      '..c.....',
      'A-..#...',
      '....#.c.',
      '.---#...',
      '.......B',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 6, curve: 4, cross: 0 },
  },
  {
    name: 'Korsningen',
    tip: 'Tåget åker rakt igenom en korsning. Kan du köra över samma ruta två gånger?',
    map: [
      '#....',
      '#.c.c',
      'A-+..',
      '##|##',
      '##B##',
    ],
    start: 'E', goal: 'N',
    inv: { straight: 2, curve: 3, cross: 0 },
  },
  {
    name: 'Inga kurvor kvar',
    tip: 'Du har inga kurvor alls. Bygg en egen korsning!',
    map: [
      'T.2.3',
      '..c.c',
      'A...4',
      '##.##',
      'T#B#T',
    ],
    start: 'E', goal: 'N',
    inv: { straight: 6, curve: 0, cross: 1 },
  },
  {
    name: 'Sjön',
    tip: 'Ta dig över sjön. Broarna kostar raka bitar.',
    map: [
      '........',
      'A..~~...',
      '...~~.c.',
      '.c.~~...',
      '...~~...',
      '.......B',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 6, curve: 6, cross: 0 },
  },
  {
    name: 'Skogen',
    tip: 'Smala stigar mellan träden.',
    map: [
      '.T...T...',
      'A..T...c.',
      '.T..T..T.',
      '..c.T....',
      'T...TT..T',
      '..T.....B',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 11, curve: 10, cross: 0 },
  },
  {
    name: 'Snurran',
    tip: 'Ibland måste tåget åka en extra runda.',
    map: [
      '#.....#',
      '...c...',
      'A-.+.-B',
      '...c...',
      '#.....#',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 2, curve: 6, cross: 0 },
  },
  {
    name: 'Långa vägen',
    tip: 'En lång resa. Kanske behövs en korsning?',
    map: [
      'A....#..',
      '###..#c.',
      '.c#.....',
      '....~~..',
      '........',
      '####...B',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 13, curve: 12, cross: 1 },
  },
  {
    name: 'Mästarbanan',
    tip: 'Allt du lärt dig behövs nu. Varje bit räknas!',
    map: [
      '..T.....',
      '.c..#.c.',
      'A...~...',
      '.#..~.#.',
      '....~...',
      'B..#....',
    ],
    start: 'E', goal: 'E',
    inv: { straight: 6, curve: 10, cross: 1 },
  },
  {
    name: 'Tunneln',
    tip: 'Tåget åker in i en tunnel och kommer ut i tunneln med samma färg. Spåret måste gå rakt in i öppningen.',
    map: [
      '...#...',
      'A.O#...',
      '...#.c.',
      '.c.#O..',
      '...#..B',
    ],
    start: 'E', goal: 'N',
    tunnels: [[[2, 1, 'S'], [4, 3, 'E']]],
    inv: { straight: 3, curve: 6, cross: 0 },
  },
  {
    name: 'Växeln',
    tip: 'En växel skickar tåget åt olika håll varannan gång. Den gula pilen visar vart tåget åker nästa gång.',
    map: [
      '...c..c.',
      '##......',
      'A.Y.Y--B',
      '##..T...',
      '....#...',
    ],
    start: 'E', goal: 'W',
    switches: [
      { at: [2, 2], stem: 'E', a: 'W', b: 'N', merge: true },
      { at: [4, 2], stem: 'W', a: 'N', b: 'E' },
    ],
    inv: { straight: 7, curve: 4, cross: 0 },
  },
  {
    name: 'Bergspasset',
    tip: 'Två tunnlar genom berget. Vilken ska du ta först?',
    map: [
      '...#....',
      'A.O#....',
      '...#..c.',
      '.c.#O...',
      '..O#....',
      'B..#O...',
    ],
    start: 'E', goal: 'E',
    tunnels: [[[2, 1, 'W'], [4, 5, 'E']], [[4, 3, 'E'], [2, 4, 'N']]],
    inv: { straight: 5, curve: 7, cross: 0 },
  },
  {
    name: 'Korsväxeln',
    tip: 'Tåget måste förbi växeln två gånger – och korsa sitt eget spår på vägen.',
    map: [
      '..T.....',
      '##...c..',
      'A.Y.Y--B',
      '##......',
      '.c....T.',
      '........',
    ],
    start: 'E', goal: 'W',
    switches: [
      { at: [2, 2], stem: 'E', a: 'W', b: 'S', merge: true },
      { at: [4, 2], stem: 'W', a: 'N', b: 'E' },
    ],
    inv: { straight: 7, curve: 8, cross: 1 },
  },
  {
    name: 'Tunnelslingan',
    tip: 'Tunnlar och växlar tillsammans. Tänk efter innan du bygger!',
    map: [
      '...O.#O.',
      '..c..#..',
      '.....#.c',
      'AY-Y.#..',
      '.....#..',
      '.O..B#O.',
    ],
    start: 'E', goal: 'N',
    tunnels: [[[3, 0, 'S'], [6, 0, 'S']], [[6, 5, 'N'], [1, 5, 'N']]],
    switches: [
      { at: [1, 3], stem: 'E', a: 'W', b: 'S', merge: true },
      { at: [3, 3], stem: 'W', a: 'N', b: 'S' },
    ],
    inv: { straight: 3, curve: 10, cross: 0 },
  },
  {
    name: 'Expertexpressen',
    tip: 'Den svåraste banan av alla. Lycka till, tågmästare!',
    map: [
      '...O.#O.',
      '..c..#..',
      '.....#.c',
      'AY-Y.#~.',
      'B+...#~.',
      '.O...#..',
      '.....#O.',
    ],
    start: 'E', goal: 'E',
    tunnels: [[[3, 0, 'S'], [6, 0, 'S']], [[6, 6, 'N'], [1, 5, 'N']]],
    switches: [
      { at: [1, 3], stem: 'E', a: 'W', b: 'S', merge: true },
      { at: [3, 3], stem: 'W', a: 'N', b: 'S' },
    ],
    inv: { straight: 4, curve: 9, cross: 0 },
  },
];

if (typeof module !== 'undefined') module.exports = LEVELS;
