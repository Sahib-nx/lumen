import { BarChart3, Home, ListOrdered, Settings, Sparkles } from 'lucide-react-native';

export interface NavItemConfig {
  name: string;
  label: string;
  icon: typeof Home;
}

export const NAV_ITEMS: readonly NavItemConfig[] = [
  { name: 'index', label: 'Home', icon: Home },
  { name: 'activity', label: 'Activity', icon: ListOrdered },
  { name: 'insights', label: 'Insights', icon: BarChart3 },
  { name: 'coach', label: 'Coach', icon: Sparkles },
  { name: 'settings', label: 'Settings', icon: Settings },
];
