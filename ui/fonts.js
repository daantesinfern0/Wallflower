export const fontPairs = [
  { id: 'plex', heading: 'IBM Plex Serif', body: 'IBM Plex Sans' },
  { id: 'fraunces', heading: 'Fraunces', body: 'DM Sans' },
  { id: 'newsreader', heading: 'Newsreader', body: 'Source Sans 3' },
  { id: 'instrument', heading: 'Instrument Sans', body: 'Instrument Sans' }
];

export const defaultFont = fontPairs[0].id;
export const isFont = id => fontPairs.some(pair => pair.id === id);
