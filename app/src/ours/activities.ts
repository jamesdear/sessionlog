import type { MaterialCommunityIcons } from '@expo/vector-icons';
import type React from 'react';

/**
 * The kinds of activity a session can hold. A session isn't gym bouldering by definition:
 * it's whatever you did, and gym bouldering is one kind among these. Only the `available`
 * ones can be logged so far; the rest show in the session's grid as coming. Training is the
 * hangboard, pickups and gym work in one (TRAINING.md).
 */
export type ActivityId = 'bouldering' | 'warmup' | 'training' | 'campus' | 'moonboard' | 'font' | 'outdoor' | 'kilter' | 'spraywall' | 'other';

export type CustomIcon = 'custom:hangboard' | 'custom:bouldering' | 'custom:board';

export type Activity = {
  id: ActivityId;
  label: string;
  /** A MaterialCommunityIcons name, or one of our own drawings (components/Activity.tsx). */
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'] | CustomIcon;
  available: boolean;
};

export const ACTIVITIES: Activity[] = [
  { id: 'bouldering', label: 'Bouldering', icon: 'custom:bouldering', available: true },
  { id: 'warmup', label: 'Warm-up / stretch', icon: 'yoga', available: false },
  { id: 'training', label: 'Training', icon: 'custom:hangboard', available: true },
  { id: 'campus', label: 'Campus', icon: 'stairs', available: false },
  { id: 'moonboard', label: 'MoonBoard', icon: 'custom:board', available: true },
  { id: 'font', label: 'Font (bleau.info)', icon: 'pine-tree', available: true },
  { id: 'outdoor', label: 'Outdoors (The Topo)', icon: 'terrain', available: true },
  { id: 'kilter', label: 'Kilter', icon: 'angle-acute', available: false },
  { id: 'spraywall', label: 'Spray wall', icon: 'wall', available: false },
  { id: 'other', label: 'Other', icon: 'dots-horizontal', available: false },
];

export const activity = (id: ActivityId) => ACTIVITIES.find((a) => a.id === id)!;
