export type PlacementKey = `wall:${number}` | `scenery:${number}` | `tile:${number}`;
export type PlacementOffset = readonly [east: number, north: number, up: number];
export type PlacementRenderMode = 'model' | 'billboard' | 'flat';
export interface WorldLightPlacement {
  /** For a model key, x, y and floor are offsets from each fixture's original map position. */
  readonly x: number;
  readonly y: number;
  readonly floor: number;
  readonly height: number;
  readonly strength: number;
}
export interface PlacementDocument {
  readonly version: 1;
  readonly entries: Readonly<Partial<Record<PlacementKey, PlacementOffset>>>;
  readonly lights?: Readonly<Record<string, WorldLightPlacement>>;
  readonly renderModes?: Readonly<Partial<Record<`scenery:${number}`, PlacementRenderMode>>>;
}
export interface PlacementProjectState {
  readonly revision: string;
  readonly document: PlacementDocument;
}
export type PlacementSave = {revision: string; key: string; light: WorldLightPlacement | null} | {
  revision: string;
  key: PlacementKey;
  offset: PlacementOffset;
  renderMode?: PlacementRenderMode | null;
}

export interface PlacementDescriptor {
  readonly version: 1;
  readonly revision: string;
}
