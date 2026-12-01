import React, { useState } from 'react';
import { Text, StyleSheet, ScrollView } from 'react-native';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { ReceiptPreview } from './ReceiptPreview';
import { Sale } from '@/services/sales';
import { useAlert } from '@/context/AlertContext';
import { usePrinterStore } from '@/store/printerStore';
import { printSale, type PrintTarget } from '@/utils/printSale';
import { Colors } from '@/constants/Colors';
import { Typography } from '@/constants/Typography';
import { Spacing } from '@/constants/Spacing';

interface ReceiptModalProps {
  visible: boolean;
  onClose: () => void;
  sale: Sale | null;
  shopName: string;
  shopPhone?: string;
  currency?: string;
  servedByName?: string;
  thankYouNote?: string;
  logoUrl?: string;
  motto?: string;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  visible,
  onClose,
  sale,
  shopName,
  shopPhone,
  currency,
  servedByName,
  thankYouNote,
  logoUrl,
  motto,
}) => {
  const [printing, setPrinting] = useState<PrintTarget | null>(null);
  const { toast } = useAlert();
  const printer = usePrinterStore((s) => s.printer);

  const handlePrint = async (target: PrintTarget) => {
    if (!sale || printing) return;
    setPrinting(target);
    try {
      const outcome = await printSale(
        sale,
        { shopName, shopPhone, currency, servedByName, thankYouNote, logoUrl, motto },
        target
      );
      // Only worth a toast when the receipt did not come out where it was aimed.
      if (outcome.fallbackReason) {
        toast({ type: 'warning', message: `${outcome.fallbackReason} Using the system printer instead.` });
      }
    } catch (error) {
      if (!/cancell?ed/i.test(error instanceof Error ? error.message : '')) {
        toast({ type: 'error', message: 'Could not open the receipt output. Retry or choose Share receipt PDF.' });
      }
    } finally {
      setPrinting(null);
    }
  };

  if (!sale) return null;

  return (
    <BottomSheet visible={visible} onClose={onClose} dismissible={printing === null}>
      <Text style={styles.heading}>{sale.invoiceNumber.startsWith('PENDING-') ? 'Sale saved on this device' : 'Sale complete'}</Text>
      {sale.invoiceNumber.startsWith('PENDING-') && (
        <Text>Server invoice number will be available after sync.</Text>
      )}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <ReceiptPreview
          sale={sale}
          shopName={shopName}
          shopPhone={shopPhone}
          currency={currency}
          servedByName={servedByName}
          thankYouNote={thankYouNote}
          logoUrl={logoUrl}
          motto={motto}
        />
      </ScrollView>

      <Button
        title={printer ? `Print to ${printer.name}` : 'Print Receipt'}
        leftIcon={printer ? 'print' : undefined}
        onPress={() => handlePrint('bluetooth')}
        loading={printing === 'bluetooth'}
        disabled={printing !== null}
        style={styles.printBtn}
      />
      {/* Escape hatch once a Bluetooth printer is saved: PDF, sharing, or a
          different printer entirely without unpairing the counter's one. */}
      {printer && (
        <Button
          title="System printer"
          variant="ghost"
          onPress={() => handlePrint('system')}
          loading={printing === 'system'}
          disabled={printing !== null}
          style={styles.printBtn}
        />
      )}
      <Button
        title="Share receipt PDF"
        variant="ghost"
        onPress={() => handlePrint('pdf')}
        loading={printing === 'pdf'}
        disabled={printing !== null}
      />
      <Button title="Done" variant="outline" onPress={onClose} disabled={printing !== null} />
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  heading: {
    fontSize: Typography.size.h3,
    fontFamily: Typography.fontFamilyBold,
    color: Colors.success,
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
  scroll: {
    // Gives height back to the action buttons below rather than pushing them
    // off the sheet on a long receipt.
    flexShrink: 1,
    marginBottom: Spacing.md,
  },
  scrollContent: {
    alignItems: 'center',
  },
  printBtn: {
    marginBottom: Spacing.sm,
  },
});
