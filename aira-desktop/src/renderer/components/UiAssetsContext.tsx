import React, { createContext, useContext } from 'react';

export interface UiAssetsValue {
  uiIcons: Record<string, string>;
  uiSprites: Record<string, string>;
}

const UiAssetsContext = createContext<UiAssetsValue>({
  uiIcons: {},
  uiSprites: {},
});

export const UiAssetsProvider: React.FC<{
  value: UiAssetsValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <UiAssetsContext.Provider value={value}>{children}</UiAssetsContext.Provider>
);

export function useUiAssets(): UiAssetsValue {
  return useContext(UiAssetsContext);
}
