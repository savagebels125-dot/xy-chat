export function createInitialData() {
  const now = Date.now();

  return {
    users: [
      {
        id: "stacey",
        username: "stacey",
        name: "Stacey (Xytrox AI)",
        avatar: "ST",
        bio: "Optional Xytrox AI assistant · Respects your privacy",
        isVirtual: true,
        hasXytroxLearn: true,
        createdAt: now
      }
    ],
    conversations: [],
    groupInvites: [],
    feeds: [
      {
        id: "feed-welcome",
        authorUsername: "stacey",
        authorName: "Stacey (Xytrox AI)",
        authorAvatar: "ST",
        authorHasXytroxLearn: true,
        category: "Community",
        text: "Welcome to XY Chat by Xytrox — an offline-first, privacy-focused social communication platform. Share updates, photos, or short videos (up to 25 MB) with the community.",
        media: null,
        likes: [],
        reactions: {},
        comments: [],
        createdAt: now
      }
    ],
    messages: [],
    reports: [],
    lastSyncAt: now
  };
}

