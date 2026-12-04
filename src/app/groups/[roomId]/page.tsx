import ChatApp from "@/components/ChatApp";

export default async function GroupChatPage({
  params,
}: {
  params: Promise<{ roomId: string }>;
}) {
  const { roomId } = await params;
  return <ChatApp roomId={roomId} />;
}
