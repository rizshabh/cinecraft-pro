describe('CameraAPI photo capture', () => {
  afterEach(() => { jest.resetModules(); jest.dontMock('react-native'); });

  const load = (cineCamera: unknown) => {
    jest.doMock('react-native', () => ({
      NativeModules: {CineCamera: cineCamera}, Platform: {OS: 'android'},
      NativeEventEmitter: jest.fn(), DeviceEventEmitter: {},
    }));
    return require('./CameraNative').CameraAPI as typeof import('./CameraNative').CameraAPI;
  };

  it('forwards options and returns the native photo result', async () => {
    const capturePhoto = jest.fn().mockResolvedValue({uri: 'file:///p.jpg', width: 4000, height: 3000, bytes: 3_000_000, format: 'jpeg'});
    const api = load({capturePhoto, isPhotoCaptureSupported: jest.fn()});
    const r = await api.capturePhoto({saveToGallery: true});
    expect(capturePhoto).toHaveBeenCalledWith({saveToGallery: true});
    expect(r.width).toBe(4000);
  });

  it('propagates native capture errors instead of inventing a result', async () => {
    const api = load({capturePhoto: jest.fn().mockRejectedValue(new Error('Stop recording before taking a photo.')), isPhotoCaptureSupported: jest.fn()});
    await expect(api.capturePhoto()).rejects.toThrow('Stop recording');
  });

  it('reports unsupported (not a crash) when the native module is missing or throws', async () => {
    expect(await load(undefined).isPhotoCaptureSupported()).toBe(false);
    const api = load({capturePhoto: jest.fn(), isPhotoCaptureSupported: jest.fn().mockRejectedValue(new Error('x'))});
    expect(await api.isPhotoCaptureSupported()).toBe(false);
  });

  it('rejects capture clearly when the native module is not linked', () => {
    expect(() => load(undefined).capturePhoto()).toThrow(/not linked/);
  });
});
