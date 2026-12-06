import type { ComponentType, PropsWithChildren } from 'react';

export function bootstrap(render: (Shell?: ComponentType<PropsWithChildren>) => void): void {
  render();
}
