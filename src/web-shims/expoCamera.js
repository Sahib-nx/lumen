import React from 'react';
import { Text, View } from 'react-native';

export function CameraView({ style, children }) {
  return React.createElement(
    View,
    {
      style: [
        {
          backgroundColor: '#122120',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
        },
        style,
      ],
    },
    React.createElement(
      Text,
      { style: { color: '#A3B4B1', fontSize: 13, textAlign: 'center' } },
      'Web Camera Preview Mock — tap gallery or inspect layout below'
    ),
    children
  );
}

export function useCameraPermissions() {
  return [{ granted: true, canAskAgain: true, status: 'granted' }, async () => ({ granted: true })];
}
