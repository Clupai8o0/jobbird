export interface WrenOptions {
  size?: number;       // bird width in px
  fly?: boolean;       // may fly around
  follow?: boolean;    // follows the cursor over its stage
  calm?: boolean;      // long pauses, fewer chirps
  floor?: number;      // 0 = feet at the bottom of the stage
  minX?: number;       // keep clear of this many px on the left
  depth?: boolean;     // hops forward and back on the floor
  startX?: number;
}
export class Wren {
  constructor(stage: HTMLElement, opts?: WrenOptions);
  destroy(): void;
}
