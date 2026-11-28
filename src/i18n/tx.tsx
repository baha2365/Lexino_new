import { Fragment, type ReactNode } from 'react';

/**
 * Puts React elements into a translated sentence: tx(t('pick.where'), { word: <b>cat</b> }).
 * Word order differs between languages, so the sentence decides where the element goes.
 */
export function tx(template: string, parts: Record<string, ReactNode>): ReactNode {
  return template.split(/(\{\w+\})/g).map((seg, i) => {
    const m = /^\{(\w+)\}$/.exec(seg);
    return <Fragment key={i}>{m && m[1] in parts ? parts[m[1]] : seg}</Fragment>;
  });
}
