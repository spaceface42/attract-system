/**
 * Pure lifecycle state machine for attract mode: no DOM, no timers.
 * The kernel feeds it events and carries out the returned effects in order.
 */
export type Phase =
  | 'disconnected'
  | 'idle'
  | 'mounting'  // first scene loading, not yet visible
  | 'active'    // visible
  | 'swapping'  // visible, replacement scene loading
  | 'exiting';  // fading out

export interface LifecycleState {
  readonly phase: Phase;
  /** Identifies the latest mount request; older results are ignored. */
  readonly ticket: number;
}

export type LifecycleEvent =
  | { type: 'connect' }
  | { type: 'disconnect' }
  | { type: 'enter' }
  | { type: 'exit' }
  | { type: 'exitDone' }
  | { type: 'sceneChanged' }
  | { type: 'ready'; ticket: number }
  | { type: 'failed'; ticket: number };

export type Effect =
  | { type: 'mount'; ticket: number }
  | { type: 'unmount' }        // also aborts a pending mount
  | { type: 'show' }
  | { type: 'hide' }
  | { type: 'startExitTimer' }
  | { type: 'cancelExitTimer' };

export interface Transition {
  readonly state: LifecycleState;
  readonly effects: readonly Effect[];
}

export const initialState: LifecycleState = { phase: 'disconnected', ticket: 0 };

export function transition(state: LifecycleState, event: LifecycleEvent): Transition {
  const { phase, ticket } = state;
  const visible = phase === 'active' || phase === 'swapping';

  const to = (next: Phase, ...effects: Effect[]): Transition => ({
    state: { phase: next, ticket },
    effects
  });
  const mount = (next: Phase, ...before: Effect[]): Transition => ({
    state: { phase: next, ticket: ticket + 1 },
    effects: [...before, { type: 'mount', ticket: ticket + 1 }]
  });
  const ignore = to(phase);
  const leave = (): Transition =>
    to('exiting', { type: 'hide' }, { type: 'startExitTimer' });

  switch (event.type) {
    case 'connect':
      return phase === 'disconnected' ? to('idle') : ignore;

    case 'disconnect':
      if (phase === 'disconnected') return ignore;
      return to(
        'disconnected',
        { type: 'cancelExitTimer' },
        ...(visible ? [{ type: 'hide' } as const] : []),
        { type: 'unmount' }
      );

    case 'enter':
      if (phase === 'idle') return mount('mounting');
      if (phase === 'exiting') {
        return mount('mounting', { type: 'cancelExitTimer' }, { type: 'unmount' });
      }
      return ignore;

    case 'exit':
      if (phase === 'mounting') return to('idle', { type: 'unmount' });
      return visible ? leave() : ignore;

    case 'exitDone':
      return phase === 'exiting' ? to('idle', { type: 'unmount' }) : ignore;

    case 'sceneChanged':
      if (phase === 'mounting') return mount('mounting', { type: 'unmount' });
      if (visible) return mount('swapping', { type: 'unmount' });
      if (phase === 'exiting') {
        return to('idle', { type: 'cancelExitTimer' }, { type: 'unmount' });
      }
      return ignore;

    case 'ready':
      if (event.ticket !== ticket) return ignore;
      if (phase === 'mounting') return to('active', { type: 'show' });
      return phase === 'swapping' ? to('active') : ignore;

    case 'failed':
      if (event.ticket !== ticket) return ignore;
      if (phase === 'mounting') return to('idle', { type: 'unmount' });
      return visible ? leave() : ignore; // swap or runtime failure
  }
}
