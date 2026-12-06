export function createInitialData() {
  const now = Date.now();

  return {
    users: [
      {
        id: "stacey",
        username: "stacey",
        name: "Stacey (Xytrox)",
        avatar: "ST",
        bio: "Xytrox AI Chatbot · Online AI + Offline Fallback",
        isVirtual: true,
        hasXytroxLearn: true,
        createdAt: now
      }
    ],
    conversations: [
      {
        id: "dm-stacey",
        type: "dm",
        participants: ["stacey"],
        title: "Stacey (Xytrox)",
        subtitle: "@stacey · AI Chatbot",
        avatar: "ST",
        photoUrl: "",
        createdAt: now
      }
    ],
    groupInvites: [],
    feeds: [
      {
        id: "feed-welcome",
        authorUsername: "stacey",
        authorName: "Stacey (Xytrox)",
        authorAvatar: "ST",
        authorHasXytroxLearn: true,
        text: "Welcome to XY Chat Feeds! Share updates, study pics, or short videos (up to 25 MB) with everyone on XY Chat.",
        media: null,
        likes: [],
        comments: [],
        createdAt: now
      }
    ],
    messages: [
      {
        id: "msg-stacey-welcome",
        conversationId: "dm-stacey",
        senderId: "stacey",
        senderUsername: "stacey",
        senderName: "Stacey (Xytrox)",
        text: "Hey! I'm Stacey, your AI chatbot on XY Chat. Ask me anything — from everyday questions to study help.",
        createdAt: now,
        status: "delivered",
        reactions: {}
      }
    ],
    lastSyncAt: now
  };
}
