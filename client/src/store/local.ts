import { create } from 'zustand';

export type CameraMode = 'player' | 'top' | 'free' | 'center';

interface DetailTarget {
  kind: 'card' | 'pack';
  objectId: string;
  origin: { x: number; y: number };
}

interface LocalState {
  detail: DetailTarget | null;
  hoveredId: string | null;
  draggingId: string | null;
  cameraMode: CameraMode;
  chatHidden: boolean;
  chatScale: number;
  menuOpen: boolean;
  adultAsk: boolean;
  adultConsentAsk: boolean;
  altZoom: boolean;
  openDetail: (detail: DetailTarget) => void;
  closeDetail: () => void;
  setHovered: (id: string | null) => void;
  setDragging: (id: string | null) => void;
  setCameraMode: (mode: CameraMode) => void;
  cycleCamera: () => void;
  setChatHidden: (v: boolean) => void;
  setChatScale: (v: number) => void;
  setMenuOpen: (v: boolean) => void;
  setAdultAsk: (v: boolean) => void;
  setAdultConsentAsk: (v: boolean) => void;
  setAltZoom: (v: boolean) => void;
}

const CAMERAS: CameraMode[] = ['player', 'top', 'free', 'center'];

export const useLocal = create<LocalState>((set, get) => ({
  detail: null,
  hoveredId: null,
  draggingId: null,
  cameraMode: 'player',
  chatHidden: false,
  chatScale: 1,
  menuOpen: false,
  adultAsk: false,
  adultConsentAsk: false,
  altZoom: false,
  openDetail: (detail) => set({ detail }),
  closeDetail: () => set({ detail: null }),
  setHovered: (hoveredId) => set({ hoveredId }),
  setDragging: (draggingId) => set({ draggingId }),
  setCameraMode: (cameraMode) => set({ cameraMode }),
  cycleCamera: () => {
    const i = CAMERAS.indexOf(get().cameraMode);
    set({ cameraMode: CAMERAS[(i + 1) % CAMERAS.length] });
  },
  setChatHidden: (chatHidden) => set({ chatHidden }),
  setChatScale: (chatScale) => set({ chatScale }),
  setMenuOpen: (menuOpen) => set({ menuOpen }),
  setAdultAsk: (adultAsk) => set({ adultAsk }),
  setAdultConsentAsk: (adultConsentAsk) => set({ adultConsentAsk }),
  setAltZoom: (altZoom) => set({ altZoom }),
}));
