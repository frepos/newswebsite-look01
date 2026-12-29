import { useEffect, useState } from 'react';
import type { Presentation } from '@newsroom/shared';
import './site-typography.css';

type Font = Presentation['font'];
const families = {
  'font-hamshahri': { family: 'News Vazir', directory: 'vazir', file: 'Vazir' },
  'font-isna': { family: 'News IRANSansX', directory: 'iransansx', file: 'IRANSansX' },
  'font-tasnim': { family: 'News IRANSansX FaNum', directory: 'iransansx-fanum', file: 'IRANSansXFaNum' },
};
const weights = [[400, 'Regular'], [500, 'Medium'], [700, 'Bold']] as const;
const pending = new Map<Font, Promise<boolean>>();

function loadFont(font: Exclude<Font, 'font-default'>) {
  const current = pending.get(font);
  if (current) return current;
  const { family, directory, file } = families[font];
  const result = Promise.all(weights.map(async ([weight, name]) => {
    const face = new FontFace(family, `url("/fonts/${directory}/${file}-${name}.woff2") format("woff2")`, { weight: String(weight) });
    return face.load();
  })).then(faces => {
    for (const face of faces) document.fonts.add(face);
    return true;
  }, () => false);
  pending.set(font, result);
  return result;
}

export function useSiteFont(font: Font) {
  const [result, setResult] = useState<{ font: Font; available: boolean }>();
  useEffect(() => {
    if (font === 'font-default') return;
    let active = true;
    void loadFont(font).then(available => { if (active) setResult({ font, available }); });
    return () => { active = false; };
  }, [font]);
  return font === 'font-default' ? true : result?.font === font ? result.available : undefined;
}
