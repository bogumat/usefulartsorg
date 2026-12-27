// Public shape shared by the model, the workshop and the contributor tools.
// A model can add its own state, hardware and process-specific commands.
export interface MachineModel {
  readonly spec: { asset: string }
  readonly busy: boolean
  readonly progress?: number
  readonly parts?: {
    items: LoosePart[]
    remove(part: LoosePart): void
  }
  advance(seconds: number): void
  stop(): void
  reset(): void
  readonly canUndo?: boolean
  readonly undoReason?: string
  undo?(): boolean | void
}

export interface LoosePart {
  id: number
  stock: { spec: { material: string, length: number, width: number, height: number, label?: string } }
  position: [number, number, number]
  rotation: { x: number, y: number, z: number, w: number }
}

export interface SavedModel<S = unknown> extends MachineModel {
  snapshot(): S
  restore(snapshot: S): void
}

export interface CameraView<M extends MachineModel> {
  angles?: [number, number]
  frame?: [number, number]
  target?: [number, number, number]
  offset?: [number, number, number]
  node?: string
  monitor?: boolean
  keepManual?: boolean
  follow?: boolean | ((model: M, held: unknown) => boolean)
  adjust?(model: M, frame: { width: number, height: number, offsetY: number }): void
}

export interface InteractiveTarget<M extends MachineModel> {
  kind: string
  object: object
  component: unknown
  machine?: M
}

export interface AxisDefinition {
  id: string
  name: string
  limits: [number, number]
  initial?: number
  pitch?: number
  divisions?: number
  slide?: { node: string, axis: 'x' | 'y' | 'z', sign: number }
  wheel?: { node: string, axis: 'x' | 'y' | 'z', sign: number }
}

export interface Capabilities<M extends MachineModel = MachineModel> {
  workView?: string
  views?: (string | {
    name: string
    title?: string
    when?(model: M): boolean
    exit?: string
    movesHardware?: boolean
  })[]
  bench?: boolean
  undo?: boolean
  keypad?: boolean
  extruder?: boolean
  sound?: 'lathe' | 'mill' | 'laser' | 'printer' | 'pnp'
  fileFormats?: string[]
  configuration?: {
    label: string
    title?: string
    active(model: M): boolean
    toggle(model: M, view: string): string | void
    reason?(model: M): string
  }
  speeds?: number[]
  speedField?: keyof M & string
  resetHint?: string
  resetReason?(model: M): string
  material?: {
    hint: string
    reason(model: M): string
    reset(model: M): void
  }
}

export interface MachiningModel extends MachineModel {
  stock: unknown
  job?: unknown
  playback: number
  resetStock(): void
}

export interface MachineSpec<M extends MachineModel> {
  asset: string
  base: string
  camera: [number, number]
  axes: AxisDefinition[]
  capabilities: Capabilities<M>
  cameras?: {
    views?: Record<string, CameraView<M> | ((model: M) => CameraView<M>)>
    margin?: number
    overview?(model: M): string
    prepare?(model: M, rig: unknown, name: string, paused: boolean): { name: string, enclosed: boolean } | void
    bounds?(model: M, rig: unknown, scene: unknown, include: (node: object) => void): void
  }
  // Process-specific fields belong to the machine.
  [key: string]: unknown
}

export type MachineDefinition<M extends MachineModel = MachineModel> = MachineSpec<M> & (
  | { Model: new (spec: MachineDefinition<M>) => M & SavedModel, process?: never }
  | { process: object, Model?: never }
)

export interface MachineStatus {
  state: 'loading' | 'off' | 'ready' | 'running' | 'paused' | 'complete' | 'blocked' | 'fault'
  message: string
}

export interface ControlProps<M extends MachineModel> {
  model: M
  view: string
  paused: boolean
  status: MachineStatus
  redraw(): void
  select(view: string): void
  showWork(): void
  inspect(part: LoosePart | null): void
}

export interface MachineUI<M extends MachineModel> {
  Controls(props: ControlProps<M>): unknown
  Run(props: ControlProps<M>): unknown
  Guide(props: { model: M }): unknown
  Hardware?(props: ControlProps<M> & { children: unknown }): unknown
  ViewControls?(props: ControlProps<M> & { children: unknown }): unknown
  machineStatus(model: M): MachineStatus
  bind(scene: unknown, model: M): { base: object, targets: Map<object, InteractiveTarget<M>>, update(): void }
}
