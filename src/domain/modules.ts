import type { Apartment } from './types';

export interface Modules {
  finances: boolean;
  shopping: boolean;
}

/**
 * Which optional modules this apartment uses: its own switches (Ajustes → Módulos) AND the master
 * switch of the build. An older server without the columns reads as off.
 */
export function modulesOf(apartment: Pick<Apartment, 'finances_enabled' | 'shopping_enabled'>, master: Modules): Modules {
  return {
    finances: master.finances && apartment.finances_enabled === true,
    shopping: master.shopping && apartment.shopping_enabled === true,
  };
}
