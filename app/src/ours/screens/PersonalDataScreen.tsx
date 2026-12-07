import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { toast } from '../../components/Sheet';
import { Button, Card, Press, Spinner, T } from '../../components/ui';
import { fmt } from '../../lib/ability';
import { relative } from '../../lib/dates';
import type { ScreenProps } from '../nav';
import { hasGymApp } from '../../api/client';
import { GYM_APP, useImport } from '../../personal/gymApp';
import { canDownloadDatabase, downloadDatabase, type DataFormat } from '../../personal/download';
import { canUploadDatabase, pickAndUploadDatabase } from '../../personal/importFile';
import { canImportExport, pickAndImportExport } from '../../personal/exports/pick';
import * as google from '../../personal/google';
import { serverAvailable } from '../../personal/server';
import { googleSheets } from '../../personal/sheets';
import { CORE_SOURCES, forgetSeen, setSheetInclude, sheetMirrors, startSheetSync, syncNow, useSync } from '../../personal/sync';
import { BackendId, usePersonal } from '../../store/local';
import { clearQueue, queueAll, recordCounts, useAscents } from '../../store/records';
import { sessions } from '../../store/sessions';
import { colors, radius, space } from '../../theme';

/**
 * Settings → Personal data. Your climbs always live on this phone (what the app reads,
 * so it's instant and works offline); tick any of the backends to keep them there too.
 * Changes sync between every ticked backend.
 */
export default function PersonalDataScreen({ navigation }: ScreenProps<'PersonalData'>) {
  const insets = useSafeAreaInsets();
  useAscents((s) => s.items); // re-render counts on change
  const counts = recordCounts();

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[s.header, { paddingTop: insets.top + space.sm }]}>
        <Press onPress={navigation.goBack} borderless style={{ padding: 8 }} ripple="rgba(0,0,0,0.08)">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Press>
        <T v="h2" color={colors.text} style={{ marginLeft: space.sm }}>
          Personal data
        </T>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xl }}>
        <T v="small" color={colors.text2}>
          {hasGymApp()
            ? `Your climbs, logbook, stats and pyramid. Your SessionLog database keeps everything and shares it between your devices; ${GYM_APP} stays in step both ways; a Google Sheet gets a copy to read.`
            : 'Your climbs, logbook, stats and pyramid. Your SessionLog database keeps everything and shares it between your devices; a Google Sheet gets a copy to read.'}
        </T>

        <Card style={{ gap: space.sm }}>
          <Choice
            on
            locked
            icon="phone-portrait-outline"
            title="This phone"
            body={`Always on: the app reads from here, so it's instant and works offline. ${fmt(counts.total)} entries.`}
          />
          {serverAvailable() ? <DatabaseChoice /> : null}
          {hasGymApp() ? <GymAppChoice phoneOnly={counts.phoneOnly} /> : null}
          <SheetsChoice />
        </Card>
        <ImportExport />
      </ScrollView>
    </View>
  );
}

function Choice({
  on,
  locked,
  icon,
  title,
  body,
  onPress,
  children,
}: {
  on: boolean;
  locked?: boolean;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  onPress?: () => void;
  children?: React.ReactNode;
}) {
  return (
    <View style={[s.option, on && s.optionOn]}>
      <Press onPress={locked ? undefined : onPress} disabled={locked} style={s.optionHead}>
        <Ionicons name={icon} size={22} color={on ? colors.accent : colors.text2} style={{ marginTop: 2 }} />
        <View style={{ flex: 1, marginLeft: space.md }}>
          <T v="h3">{title}</T>
          <T v="small" color={colors.text3} style={{ marginTop: 2 }}>
            {body}
          </T>
        </View>
        <Ionicons
          name={on ? 'checkbox' : 'square-outline'}
          size={24}
          color={locked ? colors.text3 : on ? colors.accent : colors.line2}
          style={{ marginLeft: space.sm }}
        />
      </Press>
      {children ? <View style={{ paddingHorizontal: space.md, paddingBottom: space.md }}>{children}</View> : null}
    </View>
  );
}

function ago(t: number | undefined) {
  if (!t) return 'not yet';
  const m = Math.floor((Date.now() - t) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  return relative(t);
}

/** Status line + Sync now for one backend. */
function Status({ b }: { b: BackendId }) {
  const sync = useSync((s) => s[b]);
  const last = usePersonal((s) => s.lastSync[b]);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  return (
    <View style={s.panel}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {sync.status === 'syncing' ? (
          <Spinner />
        ) : (
          <Ionicons name={sync.status === 'error' ? 'alert-circle' : 'checkmark-circle'} size={18} color={sync.status === 'error' ? colors.danger : colors.send} />
        )}
        <T v="small" color={colors.text2} style={{ marginLeft: space.sm, flex: 1 }}>
          {sync.status === 'syncing' ? 'Syncing…' : sync.status === 'error' ? 'Sync failed' : `Synced ${ago(last)}`}
        </T>
        <Press onPress={() => void syncNow(true)} disabled={sync.status === 'syncing'} borderless style={{ padding: 4 }}>
          <Ionicons name="sync" size={20} color={colors.accentText} />
        </Press>
      </View>
      {sync.error ? (
        <T v="small" color={colors.danger} style={{ marginTop: 4 }}>
          {sync.error}
        </T>
      ) : null}
    </View>
  );
}

/** The person's own database on the data server (personal/server.ts, DATA.md). */
function DatabaseChoice() {
  const [busy, setBusy] = useState<DataFormat | 'up' | null>(null);
  const download = async (format: DataFormat) => {
    setBusy(format);
    try {
      await downloadDatabase(format);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const upload = async () => {
    setBusy('up');
    try {
      const r = await pickAndUploadDatabase();
      if (r) {
        toast(r.accepted ? `Added ${fmt(r.accepted)} of ${fmt(r.rows)} entries; the rest were here already, or newer here` : `Nothing new: all ${fmt(r.rows)} entries were here already`);
        void syncNow(true);
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Choice
      on
      locked
      icon="server-outline"
      title="Your SessionLog database"
      body="Everything you log, kept safe on our server and shared between your devices: climbs, sessions, hangboard sets, outdoor ticks and settings. It's yours to download, as a spreadsheet or as the database file itself."
    >
      <Status b="server" />
      {canDownloadDatabase ? (
        <>
          <T v="smallMed" style={{ marginTop: space.md }}>
            Download my data
          </T>
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xs }}>
            <Button
              label={busy === 'xlsx' ? 'Preparing…' : 'Excel (.xlsx)'}
              tone="ghost"
              onPress={() => void download('xlsx')}
              disabled={!!busy}
              style={{ flex: 1 }}
            />
            <Button
              label={busy === 'db' ? 'Preparing…' : 'SQLite (.db)'}
              tone="ghost"
              onPress={() => void download('db')}
              disabled={!!busy}
              style={{ flex: 1 }}
            />
          </View>
          <T v="small" color={colors.text3} style={{ marginTop: space.xs }}>
            Excel: a sheet for each kind of entry, to open in Excel, Numbers or Google Sheets. SQLite: the complete file, to query or take elsewhere.
          </T>
        </>
      ) : null}
      {canUploadDatabase ? (
        <>
          <Button
            label={busy === 'up' ? 'Adding…' : 'Add from a database file'}
            icon="push-outline"
            tone="ghost"
            onPress={() => void upload()}
            disabled={!!busy}
            style={{ marginTop: space.xs }}
          />
          <T v="small" color={colors.text3} style={{ marginTop: space.xs }}>
            Adding a file merges it with what’s already here. Where both have the same entry, the newer one is kept.
          </T>
        </>
      ) : (
        <T v="small" color={colors.text3} style={{ marginTop: space.sm }}>
          To add from a database file, open Personal data on sessionlog.io.
        </T>
      )}
    </Choice>
  );
}

/**
 * Climbs from another app, by way of its data export: the copy of your data any app has to give
 * you when you ask (in the UK and EU, your right to data portability). Read here, on the website.
 */
function ImportExport() {
  const [busy, setBusy] = useState(false);
  const pick = async () => {
    setBusy(true);
    try {
      const r = await pickAndImportExport();
      if (r) {
        const at = r.gyms.length ? ` from ${r.gyms.map((g) => g.name).join(', ')}` : '';
        toast(r.added ? `Added ${fmt(r.added)} climbs${at}${r.known ? ` · ${fmt(r.known)} were here already` : ''}` : `Nothing new: all ${fmt(r.known)} climbs were here already`);
        void syncNow(true);
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card style={{ gap: space.xs }}>
      <T v="h3">Bring your climbs from another app</T>
      <T v="small" color={colors.text2}>
        Any app that keeps your climbs has to give you a copy of them when you ask: in the UK and EU it’s your right to data portability. Ask the app’s
        support for your data, then add the file it sends here. SessionLog reads Griptonite’s for now.
      </T>
      {canImportExport ? (
        <>
          <Button
            label={busy ? 'Adding…' : 'Add a data export (.zip)'}
            icon="download-outline"
            tone="ghost"
            onPress={() => void pick()}
            disabled={busy}
            style={{ marginTop: space.xs }}
          />
          <T v="small" color={colors.text3}>
            Read on this device. Climbs you already have aren’t added twice, so adding the same export again changes nothing.
          </T>
        </>
      ) : (
        <T v="small" color={colors.text3} style={{ marginTop: space.xs }}>
          To add a data export, open Personal data on sessionlog.io.
        </T>
      )}
    </Card>
  );
}

function GymAppChoice({ phoneOnly }: { phoneOnly: number }) {
  const on = usePersonal((s) => s.gymApp);
  const importedAt = usePersonal((s) => s.importedAt);
  const patch = usePersonal((s) => s.patch);
  const imp = useImport();

  const toggle = () => {
    Haptics.selectionAsync();
    if (on) {
      patch({ gymApp: false });
      clearQueue('gymApp'); // nothing left half-sent when it's switched back on
      toast(`${GYM_APP} off. New climbs stay on this phone.`);
    } else {
      patch({ gymApp: true });
      void syncNow(true);
    }
  };

  const sendPhoneOnly = () => {
    queueAll('gymApp', (a) => !a.gtId && !a.gtPosted, false);
    void syncNow(true);
    toast(`Sending ${fmt(phoneOnly)} climbs to ${GYM_APP}`);
  };

  return (
    <Choice
      on={on}
      icon="cloud-outline"
      title={GYM_APP}
      body={`Your ${GYM_APP} account. Climbs you log here go to it, and climbs logged in ${GYM_APP} show up here.`}
      onPress={toggle}
    >
      {on ? (
        <>
          <Status b="gymApp" />
          {imp.running ? (
            <View style={{ marginTop: space.sm }}>
              <View style={s.track}>
                <View style={[s.fill, { width: `${imp.total ? Math.max(4, Math.round((imp.done / imp.total) * 100)) : 4}%` }]} />
              </View>
              <T v="small" color={colors.text2} style={{ marginTop: 6 }}>
                Reading your history · {imp.step}
              </T>
            </View>
          ) : (
            <T v="small" color={colors.text3} style={{ marginTop: space.sm }}>
              {importedAt ? `Full history read ${relative(importedAt)}.` : 'Your history will be read in on the next sync.'}
              {imp.error ? ` Last attempt stopped: ${imp.error}` : ''}
            </T>
          )}
          {phoneOnly && !imp.running ? (
            <Button
              label={`Send ${fmt(phoneOnly)} phone-only climb${phoneOnly === 1 ? '' : 's'} to ${GYM_APP}`}
              icon="cloud-upload-outline"
              tone="ghost"
              onPress={sendPhoneOnly}
              style={{ marginTop: space.sm }}
            />
          ) : null}
        </>
      ) : null}
    </Choice>
  );
}

const sheetSources = () => [...CORE_SOURCES, ...sheetMirrors().map((m) => ({ key: m.key, label: m.label }))];

/** Which sources go to the sheet, one tab each: chosen while linking, changeable after. */
function SheetSources({ value, onToggle, note }: { value: Record<string, boolean> | undefined; onToggle: (key: string, on: boolean) => void; note: string }) {
  return (
    <View style={{ marginTop: space.sm }}>
      <T v="caption" color={colors.text3} style={{ marginBottom: 2 }}>
        WRITTEN TO THE SHEET, EACH TO ITS OWN TAB
      </T>
      {sheetSources().map(({ key, label }) => {
        const on = value?.[key] === true;
        return (
          <Press
            key={key}
            onPress={() => {
              Haptics.selectionAsync();
              onToggle(key, !on);
            }}
            style={s.sourceRow}
          >
            <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? colors.accent : colors.text3} />
            <T v="body" style={{ marginLeft: space.sm }}>
              {label}
            </T>
          </Press>
        );
      })}
      <T v="caption" color={colors.text3} style={{ marginTop: 2 }}>
        {note}
      </T>
    </View>
  );
}

function SheetsChoice() {
  const sheets = usePersonal((s) => s.sheets);
  const reconnect = usePersonal((s) => s.sheetsReconnect);
  const patch = usePersonal((s) => s.patch);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // linking: the sources are chosen first, so nothing is written that wasn't asked for
  const [choosing, setChoosing] = useState(false);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const anyPicked = Object.values(picked).some(Boolean);

  const connect = async () => {
    if (!anyPicked) return;
    setBusy(true);
    setError(null);
    try {
      const email = await google.signIn();
      if (!email) return;
      const sheet = await googleSheets(google.accessToken).open();
      patch({ sheets: { id: sheet.id, url: sheet.url, email, include: picked }, sheetsReconnect: false });
      setChoosing(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast(sheet.created ? 'Sheet created · writing what you ticked' : 'Found your SessionLog sheet · writing what you ticked');
      void startSheetSync();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = () => {
    Haptics.selectionAsync();
    if (sheets) {
      forgetSeen(sheets.id);
      patch({ sheets: null });
      clearQueue('sheets');
      sessions.clearQueue('sheets');
      void google.signOut();
      toast('Google Sheet disconnected. The sheet keeps what it has.');
    } else if (choosing) {
      setChoosing(false);
      setError(null);
    } else if (!busy) setChoosing(true);
  };

  return (
    <Choice
      on={!!sheets || busy || choosing}
      icon="grid-outline"
      title="Google Sheet"
      body="A sheet in your Google Drive, kept up to date as you log: only the sources you tick, each in its own tab. It's a copy to read; edits there don't come back."
      onPress={toggle}
    >
      {sheets ? (
        <>
          <Status b="sheets" />
          {sheets.email ? (
            <T v="caption" color={colors.text3} style={{ marginTop: 4 }}>
              {sheets.email}
            </T>
          ) : null}
          <SheetSources
            value={sheets.include ?? { climbs: true, sessions: true, hangs: true }}
            onToggle={setSheetInclude}
            note={Object.values(sheets.include ?? {}).some(Boolean) ? 'Unticking stops updating that tab; it keeps what it has.' : 'Nothing is ticked, so nothing goes to the sheet.'}
          />
          <Button label="Open sheet" icon="open-outline" tone="ghost" onPress={() => Linking.openURL(sheets.url)} style={{ marginTop: space.sm }} />
        </>
      ) : choosing || reconnect || error ? (
        <View style={s.panel}>
          {reconnect && !choosing ? (
            <T v="body" style={{ marginBottom: space.sm }}>
              The sheet script is no longer needed. Choose what goes to the sheet and sign in with Google once; SessionLog makes its own sheet.
            </T>
          ) : null}
          <T v="bodyMed">Choose what goes to the sheet</T>
          <SheetSources
            value={picked}
            onToggle={(key, on) => setPicked((p) => ({ ...p, [key]: on }))}
            note={anyPicked ? 'You can change this later.' : 'Tick at least one to connect.'}
          />
          <Button label="Sign in with Google" icon="logo-google" onPress={connect} loading={busy} disabled={!anyPicked} style={s.stepBtn} />
          <T v="caption" color={colors.text3} style={{ marginTop: space.sm }}>
            SessionLog creates a sheet called “SessionLog” in your Drive and can only see that one file.
          </T>
          {error ? (
            <T v="small" color={colors.danger} style={{ marginTop: 6 }}>
              {error}
            </T>
          ) : null}
        </View>
      ) : null}
    </Choice>
  );
}

const s = StyleSheet.create({
  sourceRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  header: { backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm, paddingBottom: space.md },
  option: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
  optionHead: { flexDirection: 'row', alignItems: 'flex-start', padding: space.md },
  optionOn: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  panel: { marginTop: space.xs, padding: space.md, borderRadius: radius.md, backgroundColor: colors.bg },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.line, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
  stepBtn: { marginTop: space.sm, alignSelf: 'stretch' },
});
