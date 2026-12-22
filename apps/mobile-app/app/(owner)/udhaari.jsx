import React, { useCallback, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { applyLocalCustomerPayment, listCachedCustomers } from '../../src/db/sqlite';
import { enqueueSyncTx, generateLocalRef } from '../../src/db/syncQueue';
import { runFullSync } from '../../src/sync/syncEngine';
import { getAuthSession } from '../../src/storage/secure';
import { formatINR, openWhatsAppReminder } from '../../src/utils/format';
import { COLORS, SHADOW } from '../../src/theme';

export default function OwnerUdhaariScreen() {
  const [customers, setCustomers] = useState([]);
  const [search, setSearch] = useState('');
  const [collectingFor, setCollectingFor] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('CASH');
  const [shopName, setShopName] = useState('CyclePro Shop');

  const loadDues = useCallback(async () => {
    const [rows, sess] = await Promise.all([listCachedCustomers(search), getAuthSession()]);
    setCustomers(rows.filter((c) => Number(c.current_balance || 0) > 0));
    if (sess?.shop?.name) setShopName(sess.shop.name);
  }, [search]);

  useFocusEffect(
    useCallback(() => {
      loadDues();
    }, [loadDues])
  );

  const totalOutstanding = customers.reduce((s, c) => s + Number(c.current_balance || 0), 0);

  const handleCollectPayment = async () => {
    const amt = Number(payAmount || 0);
    if (!collectingFor || amt <= 0) {
      Alert.alert('Invalid Amount', 'Enter a valid amount greater than 0.');
      return;
    }

    await enqueueSyncTx({
      txType: 'PAYMENT',
      localRefNo: generateLocalRef('DRAFT-PAY'),
      payload: {
        customer_id: collectingFor.id,
        party_id: collectingFor.id,
        amount: amt,
        payment_mode: payMode,
        payment_date: new Date().toISOString().slice(0, 10),
        notes: 'Collected via CyclePro Mobile',
      },
    });
    await applyLocalCustomerPayment(collectingFor.id, amt);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCollectingFor(null);
    setPayAmount('');
    runFullSync().catch(() => {});
    await loadDues();
    Alert.alert('Payment Recorded', `${formatINR(amt)} (${payMode}) saved & queued for sync.`);
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.surface, padding: 14 }}>
      <View style={[styles.totalBanner, SHADOW]}>
        <Text style={styles.totalLabel}>Total Pending Udhaari</Text>
        <Text style={styles.totalValue}>{formatINR(totalOutstanding)}</Text>
      </View>

      <TextInput
        style={styles.searchInput}
        value={search}
        onChangeText={setSearch}
        placeholder="Search customer name or mobile..."
      />

      <FlatList
        data={customers}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <View style={[styles.card, SHADOW]}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{item.name}</Text>
                <Text style={styles.meta}>
                  {item.phone || 'No phone'} • Ageing: {item.ageing_days || 0} days
                </Text>
              </View>
              <Text style={styles.dueAmt}>{formatINR(item.current_balance)}</Text>
            </View>

            <View style={styles.btnRow}>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: COLORS.teal }]}
                onPress={() => {
                  setCollectingFor(item);
                  setPayAmount(String(item.current_balance));
                }}
              >
                <Text style={styles.btnText}>Collect Payment</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: '#16a34a' }]}
                onPress={() =>
                  openWhatsAppReminder({
                    phone: item.whatsapp_no || item.phone,
                    customerName: item.name,
                    dueAmount: item.current_balance,
                    shopName,
                  })
                }
              >
                <Text style={styles.btnText}>WhatsApp Reminder</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
        ListEmptyComponent={
          <Text style={{ textAlign: 'center', color: COLORS.textMuted, marginTop: 30 }}>
            No pending Udhaari dues!
          </Text>
        }
      />

      <Modal visible={Boolean(collectingFor)} transparent animationType="slide">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Collect from {collectingFor?.name}</Text>
            <Text style={styles.modalSub}>
              Pending: {formatINR(collectingFor?.current_balance)}
            </Text>

            <View style={styles.modeRow}>
              {['CASH', 'UPI'].map((m) => (
                <TouchableOpacity
                  key={m}
                  style={[styles.modeTab, payMode === m && styles.modeTabActive]}
                  onPress={() => setPayMode(m)}
                >
                  <Text style={[styles.modeText, payMode === m && { color: '#fff' }]}>{m}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <TextInput
              style={styles.modalInput}
              keyboardType="numeric"
              value={payAmount}
              onChangeText={setPayAmount}
              placeholder="Amount (₹)"
            />

            <View style={styles.btnRow}>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: COLORS.textMuted }]}
                onPress={() => setCollectingFor(null)}
              >
                <Text style={styles.btnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: COLORS.teal }]}
                onPress={handleCollectPayment}
              >
                <Text style={styles.btnText}>Save Payment</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  totalBanner: {
    backgroundColor: COLORS.navy,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
  },
  totalLabel: { color: '#cbd5e1', fontSize: 12, fontWeight: '700' },
  totalValue: { color: '#fff', fontSize: 24, fontWeight: '900', marginTop: 2 },
  searchInput: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 10,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  name: { fontSize: 15, fontWeight: '800', color: COLORS.navy },
  meta: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  dueAmt: { fontSize: 16, fontWeight: '900', color: COLORS.danger },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  btn: { flex: 1, paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { backgroundColor: '#fff', borderRadius: 16, padding: 18 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: COLORS.navy },
  modalSub: { fontSize: 13, color: COLORS.textMuted, marginTop: 4, marginBottom: 12 },
  modeRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  modeTab: {
    flex: 1,
    paddingVertical: 9,
    alignItems: 'center',
    borderRadius: 8,
    backgroundColor: COLORS.surface,
  },
  modeTabActive: { backgroundColor: COLORS.navy },
  modeText: { fontWeight: '800', color: COLORS.navy },
  modalInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 6,
  },
});
