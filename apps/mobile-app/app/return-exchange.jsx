import React, { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { apiClient } from '../src/api/client';
import { findUnitByFrameLocal } from '../src/db/sqlite';
import { enqueueSyncTx, generateLocalRef } from '../src/db/syncQueue';
import { runFullSync } from '../src/sync/syncEngine';
import { setScanCallback } from '../src/utils/scanBus';
import { formatINR } from '../src/utils/format';
import { COLORS, SHADOW } from '../src/theme';

export default function ReturnExchangeScreen() {
  const router = useRouter();
  const [frameNo, setFrameNo] = useState('');
  const [unit, setUnit] = useState(null);
  const [returnType, setReturnType] = useState('EXCHANGE');
  const [condition, setCondition] = useState('GOOD');
  const [refundAmount, setRefundAmount] = useState('0');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const lookupSoldFrame = async (raw) => {
    const clean = String(raw || frameNo).trim();
    if (!clean) return;
    let found = null;
    try {
      const res = await apiClient.get(`/api/stock/by-frame/${encodeURIComponent(clean)}`);
      found = res.data?.unit || null;
    } catch {
      found = await findUnitByFrameLocal(clean, false);
    }
    if (!found) {
      Alert.alert('Not Found', `Frame '${clean}' not found.`);
      return;
    }
    setUnit(found);
    setFrameNo(found.frame_number);
    setRefundAmount(String(found.selling_price || found.mrp || 0));
  };

  const handleScan = () => {
    setScanCallback((u) => {
      setUnit(u);
      setFrameNo(u.frame_number);
      setRefundAmount(String(u.selling_price || u.mrp || 0));
    });
    router.push({ pathname: '/scanner', params: { mode: 'return' } });
  };

  const handleSubmit = async () => {
    if (!unit) {
      Alert.alert('Required', 'Look up or scan a sold cycle frame first.');
      return;
    }
    if (!reason.trim()) {
      Alert.alert('Required', 'Please enter a return/exchange reason.');
      return;
    }

    setSaving(true);
    try {
      const localRefNo = generateLocalRef('DRAFT-RET');
      await enqueueSyncTx({
        txType: 'RETURN',
        localRefNo,
        payload: {
          frame_number: unit.frame_number,
          cycle_unit_id: unit.id,
          original_invoice_id: unit.sold_invoice_id || null,
          return_type: returnType,
          condition,
          refund_amount: Number(refundAmount || 0),
          reason: reason.trim(),
        },
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const res = await runFullSync().catch(() => ({ ok: false }));
      Alert.alert(
        'Return / Exchange Recorded',
        res?.ok
          ? 'Synced with CyclePro Desktop server.'
          : `Saved offline (${localRefNo}). Will sync automatically when online.`,
        [{ text: 'OK', onPress: () => router.back() }]
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: COLORS.surface }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={[styles.card, SHADOW]}>
        <Text style={styles.title}>Lookup Sold Cycle Frame</Text>
        <View style={styles.row}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            value={frameNo}
            onChangeText={setFrameNo}
            placeholder="Frame number"
            autoCapitalize="characters"
          />
          <TouchableOpacity style={styles.findBtn} onPress={() => lookupSoldFrame(frameNo)}>
            <Text style={styles.btnText}>Find</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.findBtn, { backgroundColor: COLORS.teal }]} onPress={handleScan}>
            <Text style={styles.btnText}>📷</Text>
          </TouchableOpacity>
        </View>

        {unit ? (
          <View style={styles.unitBox}>
            <Text style={styles.unitName}>
              {unit.brand_name} {unit.model_name} ({unit.frame_number})
            </Text>
            <Text style={styles.unitMeta}>
              Status: {unit.status} • Price: {formatINR(unit.selling_price || unit.mrp)}
              {unit.sold_invoice_no ? ` • Bill: ${unit.sold_invoice_no}` : ''}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.card, SHADOW]}>
        <Text style={styles.label}>Return Type</Text>
        <View style={styles.toggleRow}>
          {['EXCHANGE', 'REFUND', 'CREDIT_NOTE'].map((t) => (
            <TouchableOpacity
              key={t}
              style={[styles.tab, returnType === t && styles.tabActive]}
              onPress={() => setReturnType(t)}
            >
              <Text style={[styles.tabText, returnType === t && styles.tabTextActive]}>{t}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={[styles.label, { marginTop: 12 }]}>Condition</Text>
        <View style={styles.toggleRow}>
          {['GOOD', 'DAMAGED'].map((c) => (
            <TouchableOpacity
              key={c}
              style={[styles.tab, condition === c && styles.tabActive]}
              onPress={() => setCondition(c)}
            >
              <Text style={[styles.tabText, condition === c && styles.tabTextActive]}>{c}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={[styles.label, { marginTop: 12 }]}>Refund / Credit Amount (₹)</Text>
        <TextInput
          style={styles.input}
          keyboardType="numeric"
          value={refundAmount}
          onChangeText={setRefundAmount}
        />

        <Text style={[styles.label, { marginTop: 12 }]}>Reason</Text>
        <TextInput
          style={[styles.input, { minHeight: 70, textAlignVertical: 'top' }]}
          multiline
          value={reason}
          onChangeText={setReason}
          placeholder="e.g. Size upgrade, gear issue, frame exchange"
        />

        <TouchableOpacity
          style={[styles.submitBtn, saving && { opacity: 0.7 }]}
          onPress={handleSubmit}
          disabled={saving}
        >
          <Text style={styles.submitText}>{saving ? 'Submitting...' : 'Submit Return / Exchange'}</Text>
        </TouchableOpacity>
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 14 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  title: { fontSize: 15, fontWeight: '800', color: COLORS.navy, marginBottom: 8 },
  row: { flexDirection: 'row', gap: 8 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    backgroundColor: '#fff',
  },
  findBtn: { backgroundColor: COLORS.navy, paddingHorizontal: 14, borderRadius: 8, justifyContent: 'center' },
  btnText: { color: '#fff', fontWeight: '700' },
  unitBox: { marginTop: 10, backgroundColor: COLORS.surface, padding: 10, borderRadius: 8 },
  unitName: { fontSize: 14, fontWeight: '700', color: COLORS.navy },
  unitMeta: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.navy, marginBottom: 6 },
  toggleRow: { flexDirection: 'row', backgroundColor: COLORS.surface, borderRadius: 8, padding: 3 },
  tab: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 6 },
  tabActive: { backgroundColor: COLORS.navy },
  tabText: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted },
  tabTextActive: { color: '#fff' },
  submitBtn: {
    backgroundColor: COLORS.teal,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 16,
  },
  submitText: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
