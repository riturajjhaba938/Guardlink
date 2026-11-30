import { useCallback, useRef, useState } from "react";
import { View, TextInput, FlatList, Text, ActivityIndicator, StyleSheet, RefreshControl, Pressable, ScrollView } from "react-native";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import api from "../../services/api";

export default function ContactsScreen() {
  const { childId: paramChildId } = useLocalSearchParams();
  const [children, setChildren] = useState([]);
  const [selectedChildId, setSelectedChildId] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const activeChildIdRef = useRef(null);

  const getChildUserId = (child) =>
    child?.childUserId || (child?.childId?._id ? String(child.childId._id) : null);

  const fetchContacts = useCallback(async (overrideChildId = null) => {
    try {
      const childrenRes = await api.get("/children");
      const list = Array.isArray(childrenRes.data) ? childrenRes.data : [];
      setChildren(list);

      if (list.length === 0) {
        activeChildIdRef.current = null;
        setSelectedChildId(null);
        setContacts([]);
        setErrorMsg("No children linked to your account.");
        return;
      }

      const requestedId = overrideChildId
        ? String(overrideChildId)
        : paramChildId
          ? String(paramChildId)
          : activeChildIdRef.current;

      const matchedChild = requestedId
        ? list.find(
            (c) =>
              getChildUserId(c) === requestedId ||
              String(c._id) === requestedId
          )
        : null;

      const child = matchedChild || list[0];
      const childId = getChildUserId(child);
      if (!childId) {
        activeChildIdRef.current = null;
        setSelectedChildId(null);
        setContacts([]);
        setErrorMsg("Child account data unavailable.");
        return;
      }

      activeChildIdRef.current = childId;
      setSelectedChildId(childId);

      const contactRes = await api.get(`/contacts/${childId}`);
      setContacts(contactRes.data.contacts || []);
      setErrorMsg("");
    } catch (err) {
      setErrorMsg("Failed to fetch contact data.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [paramChildId]);

  useFocusEffect(
    useCallback(() => {
      fetchContacts(paramChildId ? String(paramChildId) : null);
    }, [fetchContacts, paramChildId])
  );

  const onRefresh = () => {
    setRefreshing(true);
    fetchContacts(selectedChildId);
  };

  const handleSelectChild = (childId) => {
    if (!childId || childId === selectedChildId) return;
    setLoading(true);
    fetchContacts(childId);
  };

  const filtered = contacts.filter((c) =>
    c.name?.toLowerCase().includes(search.toLowerCase())
  );

  if (loading) return <ActivityIndicator style={styles.loader} size="large" />;
  if (errorMsg) {
    return (
      <ScrollView
        contentContainerStyle={styles.errorContainer}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <Text style={styles.error}>{errorMsg}</Text>
      </ScrollView>
    );
  }

  return (
    <View style={styles.container}>
      {children.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.childSelectorScroll}
          contentContainerStyle={styles.childSelectorRow}
        >
          {children.map((item) => {
            const id = getChildUserId(item);
            const isSelected = id === selectedChildId;
            return (
              <Pressable
                key={item._id}
                onPress={() => handleSelectChild(id)}
                style={[styles.childPill, isSelected && styles.childPillActive]}
              >
                <Text style={[styles.childPillText, isSelected && styles.childPillTextActive]}>
                  {item.childId?.name || item.childId?.email || "Child"}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      <TextInput
        placeholder="Search contacts..."
        value={search}
        onChangeText={setSearch}
        style={styles.searchInput}
      />
      <FlatList
        data={filtered}
        keyExtractor={(item, index) => item._id || item.id || `${item.name || "contact"}-${index}`}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListEmptyComponent={<Text style={styles.empty}>No contacts found</Text>}
        renderItem={({ item }) => (
          <View style={styles.contactItem}>
            <Text style={styles.name}>{item.name}</Text>
            <Text style={styles.phone}>
              {item.phoneNumbers?.[0]?.number || "No number"}
            </Text>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: "#fff" },
  loader: { marginTop: 50 },
  errorContainer: { flexGrow: 1, justifyContent: "center", alignItems: "center", padding: 20, backgroundColor: "#fff" },
  error: { padding: 20, color: "red", textAlign: "center" },
  childSelectorScroll: { flexGrow: 0, marginBottom: 12 },
  childSelectorRow: { gap: 8 },
  childPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "#f1f5f9",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  childPillActive: { backgroundColor: "#3366FF", borderColor: "#3366FF" },
  childPillText: { fontSize: 13, fontWeight: "600", color: "#334155" },
  childPillTextActive: { color: "#fff" },
  searchInput: { borderWidth: 1, borderColor: "#ddd", padding: 12, borderRadius: 8, marginBottom: 12 },
  empty: { textAlign: "center", marginTop: 20, color: "#666" },
  contactItem: { paddingVertical: 12, borderBottomWidth: 1, borderColor: "#eee" },
  name: { fontWeight: "600", fontSize: 16 },
  phone: { color: "#666", marginTop: 4 },
});
