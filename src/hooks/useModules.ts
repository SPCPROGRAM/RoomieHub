import { useMemo } from 'react';
import { features } from '@/config/features';
import { modulesOf, type Modules } from '@/domain/modules';
import { useApartment } from '@/providers/ApartmentProvider';

/** Finances / Groceries switched on for the current apartment (both off until it is loaded). */
export function useModules(): Modules {
  const { snapshot } = useApartment();
  const apartment = snapshot?.apartment;
  return useMemo(() => (apartment ? modulesOf(apartment, features) : { finances: false, shopping: false }), [apartment]);
}
