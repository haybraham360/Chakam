import type { ReactNode } from 'react';

/** Only a browser on a big screen needs one. See WebFrame.web.tsx. */
export const WebFrame = ({ children }: { children: ReactNode }) => children;
