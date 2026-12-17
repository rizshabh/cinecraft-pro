import React from 'react';
import {SafeAreaView, StatusBar, StyleSheet} from 'react-native';
import {CameraScreen} from './src/screens/CameraScreen';

export default function App() {
  return (
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor="#000000" translucent />
      <CameraScreen />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#000000'},
});
