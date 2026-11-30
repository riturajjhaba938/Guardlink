import { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  FlatList,
  ActivityIndicator,
  StyleSheet,
  RefreshControl,
  TextInput,
  Pressable,
  Alert,
  useColorScheme,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import api from "../../services/api";

export default function Dashboard() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const router = useRouter();

  const bgColor = isDark ? "#121212" : "#f5f5f5";
  const cardBg = isDark ? "#1e1e1e" : "#fff";
  const textColor = isDark ? "#fff" : "#111";
  const subtleText = isDark ? "#aaa" : "#666";
  const borderColor = isDark ? "#333" : "#ccc";
  const placeholderColor = isDark ? "#aaa" : "#888";

  const [children, setChildren] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [childEmail, setChildEmail] = useState("");
  const [pendingEmail, setPendingEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [deliveryMode, setDeliveryMode] = useState("");
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [otpError, setOtpError] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);

  const fetchChildren = useCallback(async () => {
    try {
      const response = await api.get("/children");
      setChildren(response.data);
    } catch (err) {
      console.error("Failed to fetch children", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchChildren();
    }, [fetchChildren])
  );

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = setTimeout(() => setResendCooldown((prev) => prev - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchChildren();
  };

  const handleRequestOtp = async (targetEmail = childEmail) => {
    const trimmed = targetEmail.trim();
    if (!trimmed) {
      Alert.alert("Validation", "Please enter the child's email address.");
      return;
    }

    setSendingOtp(true);
    setOtpError("");
    try {
      const res = await api.post("/children/request-otp", { childEmail: trimmed });
      setPendingEmail(res.data?.childEmail || trimmed);
      setDeliveryMode(res.data?.delivery || "smtp");
      setOtp("");
      setResendCooldown(30);
    } catch (err) {
      const msg = err.response?.data?.error || "Failed to send verification OTP";
      if (pendingEmail) {
        setOtpError(msg);
      } else {
        Alert.alert("Error", msg);
      }
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    const trimmedOtp = otp.trim();
    if (!/^\d{6}$/.test(trimmedOtp)) {
      setOtpError("Please enter the 6-digit OTP.");
      return;
    }

    setVerifyingOtp(true);
    setOtpError("");
    try {
      await api.post("/children/verify-otp", {
        childEmail: pendingEmail,
        otp: trimmedOtp,
      });
      setChildEmail("");
      setPendingEmail("");
      setOtp("");
      setDeliveryMode("");
      setResendCooldown(0);
      await fetchChildren();
      Alert.alert("Success", "Child verified and connected successfully!");
    } catch (err) {
      setOtpError(err.response?.data?.error || "Failed to verify OTP");
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleCancelOtp = () => {
    setPendingEmail("");
    setOtp("");
    setOtpError("");
    setDeliveryMode("");
    setResendCooldown(0);
  };

  const formatTimeAgo = (timestamp) => {
    if (!timestamp) return null;
    const diff = Date.now() - new Date(timestamp).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  };

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: bgColor }]}>
        <ActivityIndicator style={styles.loader} size="large" color="#3366FF" />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: bgColor }]}>
      {!pendingEmail ? (
        <View style={styles.addSection}>
          <TextInput
            placeholder="Enter child email..."
            placeholderTextColor={placeholderColor}
            value={childEmail}
            onChangeText={setChildEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            style={[styles.input, { backgroundColor: cardBg, borderColor, color: textColor }]}
          />
          <Pressable
            onPress={() => handleRequestOtp(childEmail)}
            disabled={sendingOtp}
            style={[styles.addButton, sendingOtp && styles.disabledButton]}
          >
            {sendingOtp ? <ActivityIndicator color="#fff" /> : <Text style={styles.addButtonText}>Send OTP</Text>}
          </Pressable>
        </View>
      ) : (
        <View style={[styles.otpCard, { backgroundColor: cardBg, borderColor }]}>
          <Text style={[styles.otpTitle, { color: textColor }]}>Verify Child Connection</Text>
          <Text style={[styles.otpSubtitle, { color: subtleText }]}>
            Enter the 6-digit OTP sent to {pendingEmail}
          </Text>
          {deliveryMode === "console" ? (
            <Text style={styles.devNotice}>
              SMTP not configured on server — check server logs for the OTP code.
            </Text>
          ) : null}

          <TextInput
            placeholder="Enter 6-digit OTP"
            placeholderTextColor={placeholderColor}
            value={otp}
            onChangeText={(val) => {
              setOtp(val.replace(/[^0-9]/g, ""));
              if (otpError) setOtpError("");
            }}
            keyboardType="number-pad"
            maxLength={6}
            style={[styles.otpInput, { backgroundColor: bgColor, borderColor, color: textColor }]}
          />

          {otpError ? <Text style={styles.errorText}>{otpError}</Text> : null}

          <View style={styles.otpActions}>
            <Pressable
              onPress={handleVerifyOtp}
              disabled={verifyingOtp}
              style={[styles.verifyButton, verifyingOtp && styles.disabledButton]}
            >
              {verifyingOtp ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.addButtonText}>Verify & Connect</Text>
              )}
            </Pressable>
          </View>

          <View style={styles.secondaryActions}>
            <Pressable
              onPress={() => handleRequestOtp(pendingEmail)}
              disabled={sendingOtp || resendCooldown > 0}
              style={styles.linkButton}
            >
              <Text
                style={[
                  styles.linkText,
                  (sendingOtp || resendCooldown > 0) && { color: subtleText },
                ]}
              >
                {resendCooldown > 0 ? `Resend OTP (${resendCooldown}s)` : "Resend OTP"}
              </Text>
            </Pressable>

            <Pressable onPress={handleCancelOtp} disabled={verifyingOtp} style={styles.linkButton}>
              <Text style={[styles.cancelText, { color: subtleText }]}>Change Email</Text>
            </Pressable>
          </View>
        </View>
      )}

      <FlatList
        data={children}
        keyExtractor={(item) => item._id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListEmptyComponent={<Text style={[styles.empty, { color: subtleText }]}>No children linked yet.</Text>}
        renderItem={({ item }) => {
          const loc = item.lastLocation;
          const contactsCount = item.contactsCount || 0;
          const locTime = formatTimeAgo(loc?.timestamp);
          const syncTime = formatTimeAgo(item.contactsLastSynced);
          const speedKmh = loc?.speed ? Math.round(loc.speed * 3.6) : 0;

          return (
            <View style={[styles.card, { backgroundColor: cardBg }]}>
              {/* Child Info Header */}
              <View style={styles.cardHeader}>
                <View style={styles.childInfo}>
                  <Ionicons name="person-circle" size={40} color="#3366FF" />
                  <View style={styles.childTextBlock}>
                    <Text style={[styles.name, { color: textColor }]}>
                      {item.childId?.name || "Unknown"}
                    </Text>
                    <Text style={[styles.email, { color: subtleText }]}>
                      {item.childId?.email || "No email"}
                    </Text>
                  </View>
                </View>
                {loc && (
                  <View style={[styles.statusDot, styles.statusOnline]}>
                    <Text style={styles.statusDotText}>●</Text>
                  </View>
                )}
              </View>

              {/* Location Data */}
              <Pressable
                style={[styles.dataRow, { borderColor: isDark ? "#333" : "#f0f0f0" }]}
                onPress={() =>
                  router.push({
                    pathname: "/(tabs)/location",
                    params: { childId: item.childUserId || item.childId?._id },
                  })
                }
              >
                <View style={styles.dataIcon}>
                  <Ionicons name="location" size={20} color={loc ? "#34C759" : "#ccc"} />
                </View>
                {loc ? (
                  <View style={styles.dataContent}>
                    <Text style={[styles.dataLabel, { color: textColor }]}>
                      Last Location
                      {locTime ? <Text style={{ color: subtleText, fontWeight: "400" }}> · {locTime}</Text> : null}
                    </Text>
                    <Text style={[styles.dataValue, { color: subtleText }]}>
                      {loc.latitude.toFixed(5)}, {loc.longitude.toFixed(5)}
                      {speedKmh > 0 ? `  •  ${speedKmh} km/h` : ""}
                    </Text>
                  </View>
                ) : (
                  <View style={styles.dataContent}>
                    <Text style={[styles.dataLabel, { color: subtleText }]}>No location data yet</Text>
                    <Text style={[styles.dataHint, { color: placeholderColor }]}>
                      Child needs to open the app to start sharing location
                    </Text>
                  </View>
                )}
                <Ionicons name="chevron-forward" size={16} color={subtleText} />
              </Pressable>

              {/* Contacts Data */}
              <Pressable
                style={[styles.dataRow, { borderColor: isDark ? "#333" : "#f0f0f0", borderBottomWidth: 0 }]}
                onPress={() =>
                  router.push({
                    pathname: "/(tabs)/contacts",
                    params: { childId: item.childUserId || item.childId?._id },
                  })
                }
              >
                <View style={styles.dataIcon}>
                  <Ionicons name="people" size={20} color={contactsCount > 0 ? "#3366FF" : "#ccc"} />
                </View>
                {contactsCount > 0 ? (
                  <View style={styles.dataContent}>
                    <Text style={[styles.dataLabel, { color: textColor }]}>
                      {contactsCount} Contact{contactsCount !== 1 ? "s" : ""} Synced
                      {syncTime ? <Text style={{ color: subtleText, fontWeight: "400" }}> · {syncTime}</Text> : null}
                    </Text>
                    <Text style={[styles.dataValue, { color: subtleText }]}>
                      Tap to view all contacts
                    </Text>
                  </View>
                ) : (
                  <View style={styles.dataContent}>
                    <Text style={[styles.dataLabel, { color: subtleText }]}>No contacts synced yet</Text>
                    <Text style={[styles.dataHint, { color: placeholderColor }]}>
                      Child needs to open the app and grant contacts permission
                    </Text>
                  </View>
                )}
                <Ionicons name="chevron-forward" size={16} color={subtleText} />
              </Pressable>
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16 },
  loader: { marginTop: 50 },
  empty: { textAlign: "center", marginTop: 20 },
  card: {
    borderRadius: 14,
    marginBottom: 16,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    overflow: "hidden",
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    paddingBottom: 12,
  },
  childInfo: { flexDirection: "row", alignItems: "center", gap: 12 },
  childTextBlock: { flexShrink: 1 },
  name: { fontSize: 18, fontWeight: "bold" },
  email: { marginTop: 2, fontSize: 13 },
  statusDot: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 },
  statusOnline: { backgroundColor: "#E8F5E9" },
  statusDotText: { color: "#34C759", fontSize: 10 },
  dataRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    gap: 12,
  },
  dataIcon: { width: 28, alignItems: "center" },
  dataContent: { flex: 1 },
  dataLabel: { fontSize: 14, fontWeight: "600" },
  dataValue: { fontSize: 12, marginTop: 2 },
  dataHint: { fontSize: 12, marginTop: 2, fontStyle: "italic" },
  addSection: { flexDirection: "row", marginBottom: 16, gap: 10 },
  input: { flex: 1, borderWidth: 1, padding: 12, borderRadius: 8, fontSize: 15 },
  addButton: {
    backgroundColor: "#3366FF",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 8,
    justifyContent: "center",
    alignItems: "center",
    minWidth: 96,
  },
  addButtonText: { color: "#fff", fontWeight: "bold", fontSize: 15 },
  disabledButton: { opacity: 0.6 },
  otpCard: {
    padding: 16,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 16,
    elevation: 2,
  },
  otpTitle: { fontSize: 17, fontWeight: "bold", marginBottom: 4 },
  otpSubtitle: { fontSize: 14, marginBottom: 12 },
  devNotice: { fontSize: 12, color: "#D97706", marginBottom: 10 },
  otpInput: {
    borderWidth: 1,
    padding: 12,
    borderRadius: 8,
    fontSize: 20,
    fontWeight: "bold",
    letterSpacing: 6,
    textAlign: "center",
    marginBottom: 10,
  },
  errorText: { color: "#EF4444", fontSize: 13, marginBottom: 10, textAlign: "center" },
  otpActions: { marginTop: 2 },
  verifyButton: {
    backgroundColor: "#3366FF",
    paddingVertical: 13,
    borderRadius: 8,
    alignItems: "center",
  },
  secondaryActions: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 12,
  },
  linkButton: { paddingVertical: 4, paddingHorizontal: 2 },
  linkText: { color: "#3366FF", fontWeight: "600", fontSize: 14 },
  cancelText: { fontSize: 14 },
});
