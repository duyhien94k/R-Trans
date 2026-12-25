// Sổ tay đàm thoại: câu mẫu tự viết song ngữ Việt–Anh theo chủ đề.
// Bấm một câu để dịch sang ngôn ngữ đích đang chọn (Google/MyMemory/offline)
// hoặc bấm loa để nghe tiếng Việt/tiếng Anh.
export interface Phrase {
  vi: string;
  en: string;
}

export interface PhraseTopic {
  id: string;
  label: string;
  phrases: Phrase[];
}

export const PHRASE_TOPICS: PhraseTopic[] = [
  {
    id: "giao-tiep",
    label: "Giao tiếp",
    phrases: [
      { vi: "Xin chào, rất vui được gặp bạn.", en: "Hello, nice to meet you." },
      { vi: "Bạn khỏe không?", en: "How are you?" },
      { vi: "Cảm ơn bạn rất nhiều.", en: "Thank you very much." },
      { vi: "Xin lỗi, tôi chưa hiểu. Bạn nói chậm lại được không?", en: "Sorry, I don't understand. Could you speak more slowly?" },
      { vi: "Bạn có thể viết ra giúp tôi không?", en: "Could you write it down for me?" },
      { vi: "Hẹn gặp lại bạn sau nhé.", en: "See you later." },
    ],
  },
  {
    id: "du-lich",
    label: "Du lịch",
    phrases: [
      { vi: "Nhà vệ sinh ở đâu vậy?", en: "Where is the restroom?" },
      { vi: "Cái này giá bao nhiêu?", en: "How much is this?" },
      { vi: "Cho tôi xem thực đơn.", en: "Can I see the menu, please?" },
      { vi: "Tôi muốn đặt một phòng cho hai người.", en: "I would like to book a room for two people." },
      { vi: "Sân bay cách đây bao xa?", en: "How far is the airport from here?" },
      { vi: "Làm ơn gọi giúp tôi một chiếc taxi.", en: "Please call a taxi for me." },
    ],
  },
  {
    id: "cong-viec",
    label: "Công việc",
    phrases: [
      { vi: "Cuộc họp bắt đầu lúc mấy giờ?", en: "What time does the meeting start?" },
      { vi: "Tôi sẽ gửi báo giá cho bạn hôm nay.", en: "I will send you the quotation today." },
      { vi: "Máy lạnh không lạnh, cần kiểm tra lại.", en: "The air conditioner is not cooling; it needs to be checked." },
      { vi: "Khi nào thì hoàn thành công việc này?", en: "When will this work be finished?" },
      { vi: "Bạn có thể xác nhận lại bằng email không?", en: "Could you confirm that by email?" },
      { vi: "Chúng ta cần kiểm tra thiết bị trước khi bàn giao.", en: "We need to check the equipment before handover." },
    ],
  },
  {
    id: "hoc-tap",
    label: "Học tập",
    phrases: [
      { vi: "Từ này nghĩa là gì?", en: "What does this word mean?" },
      { vi: "Bạn đọc lại từ này giúp tôi được không?", en: "Could you pronounce this word for me?" },
      { vi: "Tôi đang học tiếng Anh mỗi ngày.", en: "I am learning English every day." },
      { vi: "Cho tôi một ví dụ với từ này.", en: "Give me an example with this word." },
      { vi: "Tôi muốn luyện nói với bạn.", en: "I want to practice speaking with you." },
      { vi: "Bài tập này khó quá.", en: "This exercise is too difficult." },
    ],
  },
];
