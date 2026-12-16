import React, { createContext, useContext } from 'react';

const ShareCtx = createContext({
  hasShareIntent: false,
  shareIntent: null,
  resetShareIntent: () => {},
});

export function ShareIntentProvider({ children }) {
  return React.createElement(React.Fragment, null, children);
}

export function useShareIntentContext() {
  return useContext(ShareCtx);
}
