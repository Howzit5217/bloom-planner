import * as IntentLauncher from 'expo-intent-launcher';
import { allowQuietDelete, deleteQuietly } from '../pikmin';

/**
 * Deleting a screenshot without Android's question: nobody sees the picture before it goes, so these
 * hold it to the one that was read.
 */
const mockDeleted: string[] = [];
const mockPhone = {
  manage: true,
  access: { granted: true, accessPrivileges: 'all' as string },
  /** The phone's pictures: what's in each, and its size. */
  pictures: {} as Record<string, { contents: string; w: number; h: number; name: string }>,
  /** The app's own files. */
  files: {} as Record<string, string>,
};

jest.mock('react-native', () => ({ Platform: { OS: 'android', Version: 36 } }));
jest.mock('expo', () => ({ requireOptionalNativeModule: () => ({ canManageMedia: () => mockPhone.manage }) }));
jest.mock('expo-intent-launcher', () => ({
  startActivityAsync: jest.fn(async () => {
    mockPhone.manage = true;
  }),
}));
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache' },
  File: class {
    uri: string;
    constructor(...parts: string[]) {
      this.uri = parts.join('/');
    }
    get exists() {
      return this.uri in mockPhone.files;
    }
    delete() {
      delete mockPhone.files[this.uri];
    }
    async copy(to: { uri: string }) {
      const from = mockPhone.pictures[this.uri]?.contents ?? mockPhone.files[this.uri];
      if (from == null) throw new Error('No such file');
      mockPhone.files[to.uri] = from;
    }
    async digest() {
      if (!(this.uri in mockPhone.files)) throw new Error('No such file');
      return `sha of ${mockPhone.files[this.uri]}`;
    }
  },
}));
jest.mock('expo-media-library', () => {
  class Asset {
    id: string;
    constructor(uri: string) {
      this.id = uri;
    }
    private get pic() {
      const p = mockPhone.pictures[this.id];
      if (!p) throw new Error('Not found');
      return p;
    }
    getWidth = async () => this.pic.w;
    getHeight = async () => this.pic.h;
    getFilename = async () => this.pic.name;
    getInfo = async () => ({ uri: `file:///storage/${this.pic.name}` });
    delete = async () => {
      if (!mockPhone.pictures[this.id]) throw new Error('Not found');
      delete mockPhone.pictures[this.id];
      mockDeleted.push(this.id);
    };
  }
  class Query {
    eq = () => this;
    orderBy = () => this;
    limit = () => this;
    exe = async () => Object.keys(mockPhone.pictures).map((id) => new Asset(id));
  }
  return { Asset, Query, AssetField: {}, MediaType: {}, getPermissionsAsync: async () => mockPhone.access, requestPermissionsAsync: async () => mockPhone.access };
});

const at = (n: number) => `content://media/external/images/media/${n}`;
const READ = 'file:///cache/ImagePicker/read.png';
/** A screenshot picked in Android's photo picker, which names it by its number. */
const picked = (n: number) => ({ assetId: null, fileName: `${n}.png`, width: 1080, height: 2340, uri: READ });

beforeEach(() => {
  mockDeleted.length = 0;
  mockPhone.manage = true;
  mockPhone.access = { granted: true, accessPrivileges: 'all' };
  mockPhone.pictures = {
    [at(516)]: { contents: 'level 42', w: 1080, h: 2340, name: 'Screenshot_1.png' },
    [at(517)]: { contents: 'a birthday', w: 1080, h: 2340, name: 'Screenshot_2.png' },
  };
  mockPhone.files = { [READ]: 'level 42' };
  jest.mocked(IntentLauncher.startActivityAsync).mockClear();
});

describe('deleting without a question', () => {
  it('deletes the picked screenshot, and only that one', async () => {
    expect(await deleteQuietly(picked(516))).toBe(true);
    expect(mockDeleted).toEqual([at(516)]);
  });

  it('deletes the one found after the game, by its own address', async () => {
    expect(await deleteQuietly({ contentUri: at(517) })).toBe(true);
    expect(mockDeleted).toEqual([at(517)]);
  });

  it("leaves a picture of the same size alone when it isn't what was read", async () => {
    expect(await deleteQuietly(picked(517))).toBe(false);
    expect(mockDeleted).toEqual([]);
  });

  it('leaves everything when what was read is gone, so it can’t be compared', async () => {
    mockPhone.files = {};
    expect(await deleteQuietly(picked(516))).toBe(false);
    expect(mockDeleted).toEqual([]);
  });

  it('leaves no copy of the picture behind', async () => {
    await deleteQuietly(picked(517));
    expect(Object.keys(mockPhone.files)).toEqual([READ]);
  });

  it('does nothing while Android would ask: media management off, or only some pictures allowed', async () => {
    mockPhone.manage = false;
    expect(await deleteQuietly(picked(516))).toBe(false);
    mockPhone.manage = true;
    mockPhone.access = { granted: true, accessPrivileges: 'limited' };
    expect(await deleteQuietly(picked(516))).toBe(false);
    expect(mockDeleted).toEqual([]);
  });
});

describe('turning it on', () => {
  it("opens Android's screen for it only when it's still needed", async () => {
    mockPhone.manage = false;
    expect(await allowQuietDelete()).toBe('allowed');
    expect(IntentLauncher.startActivityAsync).toHaveBeenCalledWith('android.settings.REQUEST_MANAGE_MEDIA', { data: 'package:io.github.howzit5217.bloomplanner' });
    jest.mocked(IntentLauncher.startActivityAsync).mockClear();
    expect(await allowQuietDelete()).toBe('allowed');
    expect(IntentLauncher.startActivityAsync).not.toHaveBeenCalled();
  });

  it('says what is missing', async () => {
    mockPhone.manage = false;
    jest.mocked(IntentLauncher.startActivityAsync).mockResolvedValueOnce({ resultCode: 0 });
    expect(await allowQuietDelete()).toBe('media');
    mockPhone.access = { granted: false, accessPrivileges: 'none' };
    expect(await allowQuietDelete()).toBe('pictures');
  });
});
