"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const FAQS: FaqItem[] = [
  {
    id: "faq-free",
    question: "Is the first mock interview really free?",
    answer:
      "Yes. Every new account receives 1 free interview credit on signup with access to the AI interviewer, live code runner, and full feedback report. No credit card or UPI details are required.",
  },
  {
    id: "faq-camera",
    question: "Do I need a camera?",
    answer:
      "No. Practice mode needs no camera at all. The camera is optional and only used in Proctored mode to simulate campus test rules, where video is processed locally on your device and is never uploaded or stored.",
  },
  {
    id: "faq-resume",
    question: "Is my resume safe?",
    answer:
      "Yes. Uploaded PDF resumes are parsed only to generate relevant project cross-questions and ATS feedback for your session. Your resume is never shared with external recruiters, and you control your interview history.",
  },
  {
    id: "faq-rounds",
    question: "Which rounds and topics are covered?",
    answer:
      "You can practice DSA and coding with a live code runner, CS fundamentals (OS, DBMS, CN), System design basics, HR and behavioural (STAR) rounds, resume-based questioning, and job-description resume tailoring.",
  },
  {
    id: "faq-mobile",
    question: "Does it work on mobile?",
    answer:
      "Yes. The app is designed mobile-first so you can run conversational CS fundamentals and HR interviews, use optional voice input, and review your scorecards on a smartphone browser.",
  },
  {
    id: "faq-hinglish",
    question: "Can I practice in Hinglish?",
    answer:
      "Yes! You can answer in English or natural technical Hinglish. Evaluation focuses on your problem-solving logic, clarity, and core CS concepts rather than accent.",
  },
];

export function FaqAccordion() {
  const [openId, setOpenId] = useState<string | null>("faq-free");

  const toggleFaq = (id: string) => {
    setOpenId((prev) => (prev === id ? null : id));
  };

  return (
    <div className="space-y-3 max-w-3xl mx-auto text-left">
      {FAQS.map((faq) => {
        const isOpen = openId === faq.id;
        return (
          <div
            key={faq.id}
            className="rounded-2xl border border-border bg-card overflow-hidden shadow-sm transition-colors"
          >
            <button
              type="button"
              onClick={() => toggleFaq(faq.id)}
              aria-expanded={isOpen}
              className="w-full min-h-[52px] flex items-center justify-between p-4 sm:p-5 text-left text-sm sm:text-base font-bold text-foreground hover:text-accent-text focus:outline-none focus-visible:ring-2 focus-visible:ring-primary gap-4"
            >
              <span>{faq.question}</span>
              <ChevronDown
                className={`w-4 h-4 shrink-0 text-muted-foreground transition-transform duration-200 ${
                  isOpen ? "rotate-180 text-accent-text" : ""
                }`}
              />
            </button>
            {isOpen && (
              <div className="px-4 pb-4 sm:px-5 sm:pb-5 text-sm text-secondary leading-relaxed border-t border-border pt-3">
                {faq.answer}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
