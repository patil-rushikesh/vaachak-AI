export const tracks = [
  {
    voice: true,
    title: "Interview practice",
    role: "Interviewer",
    icon: "briefcase-outline",
    goal: "Describe an action you took and what changed because of it.",
    opening:
      "Tell me about a time a team project went off track. What did you do?",
    follow:
      "What was one decision you personally made, and how did you know it helped?",
    tip: "Pick one decision. Link it to a change someone else could have observed.",
    transfer:
      "You're interviewing for a club role. Tell me about a time you helped someone meet a deadline.",
    example:
      "I split the poster into two parts and took the layout myself. That gave my teammate time to finish the figures before print day.",
  },
  {
    voice: true,
    title: "Talk it through",
    role: "Teammate",
    icon: "mic-outline",
    goal: "Explain an idea to someone hearing it for the first time.",
    opening: "I'm new here. How does your study group actually work?",
    follow:
      "If I showed up tomorrow, what would the first five minutes look like?",
    tip: "Start with what the listener will do first. Add one concrete example, then pause.",
    transfer:
      "A friend wants to try your favourite game. Talk them through their very first turn.",
    example:
      "First, pick one card and read its clue aloud. For example, if it says ocean, your team might guess wave. Want to try one?",
  },
  {
    voice: false,
    title: "Chat repair",
    role: "Group chat partner",
    icon: "chatbubbles-outline",
    goal: "Acknowledge the other person's concern and agree on a next step.",
    opening:
      "You changed our slides without telling me. I spent all evening on those!",
    follow: "I hear you. How can we keep this from happening before we submit?",
    tip: "Name the impact in their words and offer one action they can accept or change.",
    transfer:
      "A friend messages, “Everyone picked a time without asking me.” How would you reply?",
    example:
      "It sounds like you felt left out. Can you send two times that work for you? I'll put both back to the group.",
  },
];
export type Track = (typeof tracks)[number];
