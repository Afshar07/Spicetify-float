import type { InjectionKey } from 'vue'

/** Where FLOAT's keyboard shortcuts listen: the PiP window, or the inline root. */
export const keyTargetKey: InjectionKey<Window | HTMLElement> = Symbol('float-key-target')
