// The table screen with the 3D room behind it. Loaded only when the address has ?3d in it.
import type { Session } from '../net/session';
import type { Screen } from './dom';
import { createScene } from './scene';
import { tableScreen } from './table';

export function tableScreen3d(session: Session, quit: () => void): Screen {
  const flat = tableScreen(session, quit);
  try {
    const scene = createScene(flat.el, session);
    return { ...flat, close() { scene.close(); flat.close?.(); } };
  } catch { // no 3D on this computer: the flat table works everywhere
    flat.el.classList.remove('three');
    flat.el.querySelector('.stage')?.remove();
    return flat;
  }
}
