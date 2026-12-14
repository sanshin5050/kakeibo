// Minimal local ambient types for the Google API loader and Picker.
interface PickerDoc { id: string }
interface PickerResponse { action: string; docs?: PickerDoc[] }
interface PickerBuilder {
  addView(view: unknown): PickerBuilder;
  setOAuthToken(token: string): PickerBuilder;
  setDeveloperKey(key: string): PickerBuilder;
  setAppId(id: string): PickerBuilder;
  setCallback(cb: (r: PickerResponse) => void): PickerBuilder;
  build(): { setVisible(v: boolean): void };
}
interface DocsView {
  setFileIds(ids: string): DocsView;
  setOwnedByMe(own: boolean): DocsView;
}
interface GooglePicker {
  DocsView: new (viewId: string) => DocsView;
  PickerBuilder: new () => PickerBuilder;
  View: new (viewId: string) => unknown;
  ViewId: { SPREADSHEETS: string };
  Action: { PICKED: string; CANCEL: string };
}
interface GapiLike { load(name: string, opts: { callback: () => void; onerror?: () => void }): void }

declare global {
  interface Window {
    gapi?: GapiLike;
    google?: { picker?: GooglePicker };
  }
}

const GAPI_SRC = 'https://apis.google.com/js/api.js';
let pickerReady: Promise<GooglePicker> | null = null;

function loadPicker(): Promise<GooglePicker> {
  pickerReady ??= new Promise<GooglePicker>((resolve, reject) => {
    const fail = () => { pickerReady = null; reject(new Error('Google Picker を読み込めませんでした')); };
    const onLoaded = () => {
      if (!window.gapi) { fail(); return; }
      window.gapi.load('picker', {
        callback: () => {
          const p = window.google?.picker;
          if (p) resolve(p); else fail();
        },
        onerror: fail,
      });
    };
    if (window.gapi) { onLoaded(); return; }
    const script = document.createElement('script');
    script.src = GAPI_SRC;
    script.async = true;
    script.onload = onLoaded;
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return pickerReady;
}

/** Shows the Google Picker limited to spreadsheets (pinned to one file when a hint is given). Resolves the picked file id, or null on cancel. */
export async function pickHouseholdFile(apiKey: string, appId: string, token: string, fileIdHint?: string): Promise<string | null> {
  const picker = await loadPicker();
  return new Promise<string | null>((resolve) => {
    const builder = new picker.PickerBuilder();
    if (fileIdHint) {
      builder.addView(new picker.DocsView(picker.ViewId.SPREADSHEETS).setFileIds(fileIdHint));
    } else {
      builder
        .addView(new picker.DocsView(picker.ViewId.SPREADSHEETS).setOwnedByMe(false))
        .addView(new picker.View(picker.ViewId.SPREADSHEETS));
    }
    builder
      .setOAuthToken(token)
      .setDeveloperKey(apiKey)
      .setAppId(appId)
      .setCallback((r) => {
        if (r.action === picker.Action.PICKED) resolve(r.docs?.[0]?.id ?? null);
        else if (r.action === picker.Action.CANCEL) resolve(null);
      })
      .build()
      .setVisible(true);
  });
}
