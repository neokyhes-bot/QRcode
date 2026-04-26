"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import QRCode from "qrcode";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured,
} from "@/lib/supabase/client";

function getFriendlyAuthErrorMessage(rawMessage: string) {
  const message = rawMessage.toLowerCase();

  if (message.includes("email rate limit exceeded")) {
    return "이메일 발송 제한에 걸렸습니다. 잠시 후 다시 시도하거나, 이미 가입한 계정이면 로그인 탭에서 바로 로그인해 주세요.";
  }

  if (message.includes("email not confirmed")) {
    return "이메일 인증이 아직 완료되지 않았습니다. 메일함에서 인증 링크를 눌러 주세요.";
  }

  if (message.includes("invalid login credentials")) {
    return "로그인 정보가 올바르지 않습니다. 이메일과 비밀번호를 다시 확인해 주세요.";
  }

  if (message.includes("security purposes")) {
    return "보안 제한으로 요청 간 최소 대기시간이 필요합니다. 잠시 후 다시 시도해 주세요.";
  }

  return rawMessage;
}

const AUTH_EMAIL_COOLDOWN_SECONDS = 65;

type QrHistory = {
  id: string;
  source_text: string;
  created_at: string;
};

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("이미지를 불러오지 못했습니다."));
    image.src = src;
  });
}

async function composeQrWithCenterLogo(qrDataUrl: string) {
  const qrImage = await loadImage(qrDataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = qrImage.width;
  canvas.height = qrImage.height;

  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Canvas context unavailable");
  }

  context.drawImage(qrImage, 0, 0);

  try {
    const logoImage = await loadImage("/api/logo");
    const logoSize = Math.floor(canvas.width * 0.2);
    const logoPadding = Math.floor(logoSize * 0.2);
    const boxSize = logoSize + logoPadding * 2;
    const boxX = (canvas.width - boxSize) / 2;
    const boxY = (canvas.height - boxSize) / 2;

    context.fillStyle = "#ffffff";
    context.fillRect(boxX, boxY, boxSize, boxSize);
    context.drawImage(
      logoImage,
      boxX + logoPadding,
      boxY + logoPadding,
      logoSize,
      logoSize,
    );
  } catch {
    return qrDataUrl;
  }

  return canvas.toDataURL("image/png");
}

export default function Home() {
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const [session, setSession] = useState<Session | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(isSupabaseConfigured);
  const [authMessage, setAuthMessage] = useState<string>("");
  const [authError, setAuthError] = useState<string>("");

  const [signInEmail, setSignInEmail] = useState("");
  const [signInPassword, setSignInPassword] = useState("");
  const [signUpEmail, setSignUpEmail] = useState("");
  const [signUpPassword, setSignUpPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState("");
  const [emailCooldownUntil, setEmailCooldownUntil] = useState(0);
  const [nowTimestamp, setNowTimestamp] = useState(() => Date.now());

  const [sourceText, setSourceText] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [qrError, setQrError] = useState("");
  const [qrPersistMessage, setQrPersistMessage] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isDeletingQrId, setIsDeletingQrId] = useState<string | null>(null);
  const [qrHistories, setQrHistories] = useState<QrHistory[]>([]);
  const remainingCooldownSeconds = Math.max(
    0,
    Math.ceil((emailCooldownUntil - nowTimestamp) / 1000),
  );
  const isEmailActionCoolingDown = remainingCooldownSeconds > 0;

  const startEmailCooldown = () => {
    setEmailCooldownUntil(Date.now() + AUTH_EMAIL_COOLDOWN_SECONDS * 1000);
  };

  useEffect(() => {
    if (!supabase) {
      return;
    }

    const initialize = async () => {
      const { data, error } = await supabase.auth.getSession();

      if (error) {
        setAuthError(error.message);
      } else {
        setSession(data.session);
        if (data.session?.user?.id) {
          const { data: histories, error: loadError } = await supabase
            .from("qr_histories")
            .select("id, source_text, created_at")
            .eq("user_id", data.session.user.id)
            .order("created_at", { ascending: false })
            .limit(8);

          if (loadError) {
            setQrPersistMessage("QR 이력을 불러오지 못했습니다.");
          } else {
            setQrHistories(histories ?? []);
          }
        }
      }

      setIsAuthLoading(false);
    };

    initialize();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (nextSession?.user?.id) {
        void (async () => {
          const { data: histories, error: loadError } = await supabase
            .from("qr_histories")
            .select("id, source_text, created_at")
            .eq("user_id", nextSession.user.id)
            .order("created_at", { ascending: false })
            .limit(8);

          if (loadError) {
            setQrPersistMessage("QR 이력을 불러오지 못했습니다.");
          } else {
            setQrHistories(histories ?? []);
          }
        })();
      } else {
        setQrHistories([]);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    if (!isEmailActionCoolingDown) {
      return;
    }

    const timerId = window.setInterval(() => {
      setNowTimestamp(Date.now());
    }, 1000);

    return () => {
      window.clearInterval(timerId);
    };
  }, [isEmailActionCoolingDown]);

  const handleSignIn = async () => {
    if (!supabase) {
      return;
    }

    setIsSubmitting(true);
    setAuthError("");
    setAuthMessage("");

    const { error } = await supabase.auth.signInWithPassword({
      email: signInEmail,
      password: signInPassword,
    });

    if (error) {
      setAuthError(getFriendlyAuthErrorMessage(error.message));
      if (error.message.toLowerCase().includes("email not confirmed")) {
        setPendingVerificationEmail(signInEmail.trim());
      }
    } else {
      setAuthMessage("로그인에 성공했습니다.");
      setSignInPassword("");
    }

    setIsSubmitting(false);
  };

  const handleSignUp = async () => {
    if (!supabase) {
      return;
    }
    if (isEmailActionCoolingDown) {
      setAuthError(
        `메일 발송 요청 간격 제한 중입니다. ${remainingCooldownSeconds}초 후 다시 시도해 주세요.`,
      );
      return;
    }

    setIsSubmitting(true);
    setAuthError("");
    setAuthMessage("");

    const { error } = await supabase.auth.signUp({
      email: signUpEmail,
      password: signUpPassword,
    });

    if (error) {
      setAuthError(getFriendlyAuthErrorMessage(error.message));
      setPendingVerificationEmail(signUpEmail.trim());
      if (
        error.message.toLowerCase().includes("rate limit") ||
        error.message.toLowerCase().includes("security purposes")
      ) {
        startEmailCooldown();
      }
    } else {
      setAuthMessage(
        "회원가입 요청이 완료되었습니다. 이메일 인증 설정이 켜져 있다면 메일을 확인하세요.",
      );
      setSignUpPassword("");
      setPendingVerificationEmail(signUpEmail.trim());
      startEmailCooldown();
    }

    setIsSubmitting(false);
  };

  const handleResendVerification = async () => {
    if (!supabase || !pendingVerificationEmail) {
      return;
    }
    if (isEmailActionCoolingDown) {
      setAuthError(
        `메일 발송 요청 간격 제한 중입니다. ${remainingCooldownSeconds}초 후 다시 시도해 주세요.`,
      );
      return;
    }

    setIsSubmitting(true);
    setAuthError("");
    setAuthMessage("");

    const { error } = await supabase.auth.resend({
      type: "signup",
      email: pendingVerificationEmail,
      options: {
        emailRedirectTo: window.location.origin,
      },
    });

    if (error) {
      setAuthError(getFriendlyAuthErrorMessage(error.message));
      if (
        error.message.toLowerCase().includes("rate limit") ||
        error.message.toLowerCase().includes("security purposes")
      ) {
        startEmailCooldown();
      }
    } else {
      setAuthMessage("인증 메일을 다시 보냈습니다. 메일함(스팸함 포함)을 확인해 주세요.");
      startEmailCooldown();
    }

    setIsSubmitting(false);
  };

  const handleSignOut = async () => {
    if (!supabase) {
      return;
    }

    setAuthError("");
    setAuthMessage("");
    setQrDataUrl("");
    setSourceText("");
    setQrHistories([]);
    setQrPersistMessage("");

    const { error } = await supabase.auth.signOut();
    if (error) {
      setAuthError(getFriendlyAuthErrorMessage(error.message));
    } else {
      setAuthMessage("로그아웃되었습니다.");
    }
  };

  const handleGenerateQr = async () => {
    const trimmedText = sourceText.trim();

    if (!trimmedText) {
      setQrError("QR 코드로 변환할 텍스트를 입력해 주세요.");
      setQrDataUrl("");
      return;
    }

    if (trimmedText.length > 2000) {
      setQrError("입력 텍스트는 2,000자 이하로 제한됩니다.");
      setQrDataUrl("");
      return;
    }

    setQrError("");
    setQrPersistMessage("");
    setIsGenerating(true);

    try {
      const rawDataUrl = await QRCode.toDataURL(trimmedText, {
        errorCorrectionLevel: "M",
        margin: 1,
        width: 360,
      });
      const dataUrl = await composeQrWithCenterLogo(rawDataUrl);
      setQrDataUrl(dataUrl);

      if (supabase && session?.user?.id) {
        const { error } = await supabase.from("qr_histories").insert({
          user_id: session.user.id,
          source_text: trimmedText,
        });

        if (error) {
          setQrPersistMessage("QR 생성 기록 저장에 실패했습니다.");
        } else {
          setQrPersistMessage("QR 생성 기록이 저장되었습니다.");
          const { data: histories, error: loadError } = await supabase
            .from("qr_histories")
            .select("id, source_text, created_at")
            .eq("user_id", session.user.id)
            .order("created_at", { ascending: false })
            .limit(8);

          if (loadError) {
            setQrPersistMessage("QR 생성 기록은 저장했지만 목록을 불러오지 못했습니다.");
          } else {
            setQrHistories(histories ?? []);
          }
        }
      }
    } catch {
      setQrError("QR 코드를 생성하지 못했습니다. 잠시 후 다시 시도해 주세요.");
      setQrDataUrl("");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDeleteQrHistory = async (historyId: string) => {
    if (!supabase || !session?.user?.id) {
      return;
    }

    setIsDeletingQrId(historyId);
    setAuthError("");
    setQrPersistMessage("");

    const { error } = await supabase
      .from("qr_histories")
      .delete()
      .eq("id", historyId)
      .eq("user_id", session.user.id);

    if (error) {
      setAuthError("QR 기록 삭제에 실패했습니다.");
      setIsDeletingQrId(null);
      return;
    }

    setQrHistories((previous) => previous.filter((history) => history.id !== historyId));
    setQrPersistMessage("선택한 QR 기록을 삭제했습니다.");
    setIsDeletingQrId(null);
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col items-center justify-center px-6 py-10">
      <section className="w-full max-w-xl space-y-6">
        <header className="space-y-2 text-center">
          <h1 className="text-3xl font-semibold tracking-tight">QR 코드 생성기</h1>
          <p className="text-muted-foreground">
            Supabase 인증 후 텍스트를 안전하게 QR 코드로 변환합니다.
          </p>
        </header>

        {!isSupabaseConfigured && (
          <Alert variant="destructive">
            <AlertTitle>환경변수 설정 필요</AlertTitle>
            <AlertDescription>
              `.env.local` 파일에 `NEXT_PUBLIC_SUPABASE_URL`과
              `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`를 설정해 주세요.
            </AlertDescription>
          </Alert>
        )}

        {authError && (
          <Alert variant="destructive">
            <AlertTitle>오류</AlertTitle>
            <AlertDescription>{authError}</AlertDescription>
          </Alert>
        )}

        {authMessage && (
          <Alert>
            <AlertTitle>안내</AlertTitle>
            <AlertDescription>{authMessage}</AlertDescription>
          </Alert>
        )}

        {!session ? (
          <Card>
            <CardHeader>
              <CardTitle>회원가입 / 로그인</CardTitle>
            </CardHeader>
            <CardContent>
              <Tabs defaultValue="sign-in" className="w-full">
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="sign-in">로그인</TabsTrigger>
                  <TabsTrigger value="sign-up">회원가입</TabsTrigger>
                </TabsList>

                <TabsContent value="sign-in" className="mt-4 space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="sign-in-email">이메일</Label>
                    <Input
                      id="sign-in-email"
                      type="email"
                      placeholder="you@example.com"
                      autoComplete="email"
                      value={signInEmail}
                      onChange={(event) => setSignInEmail(event.target.value)}
                      disabled={isSubmitting || !isSupabaseConfigured || isAuthLoading}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="sign-in-password">비밀번호</Label>
                    <Input
                      id="sign-in-password"
                      type="password"
                      autoComplete="current-password"
                      value={signInPassword}
                      onChange={(event) => setSignInPassword(event.target.value)}
                      disabled={isSubmitting || !isSupabaseConfigured || isAuthLoading}
                    />
                  </div>
                  <Button
                    className="w-full"
                    onClick={handleSignIn}
                    disabled={isSubmitting || !isSupabaseConfigured || isAuthLoading}
                  >
                    로그인
                  </Button>
                  {pendingVerificationEmail && (
                    <Button
                      className="w-full"
                      variant="outline"
                      onClick={handleResendVerification}
                      disabled={
                        isSubmitting ||
                        !isSupabaseConfigured ||
                        isAuthLoading ||
                        isEmailActionCoolingDown
                      }
                    >
                      {isEmailActionCoolingDown
                        ? `재전송 대기 (${remainingCooldownSeconds}s)`
                        : "인증 메일 재전송"}
                    </Button>
                  )}
                </TabsContent>

                <TabsContent value="sign-up" className="mt-4 space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="sign-up-email">이메일</Label>
                    <Input
                      id="sign-up-email"
                      type="email"
                      placeholder="you@example.com"
                      autoComplete="email"
                      value={signUpEmail}
                      onChange={(event) => setSignUpEmail(event.target.value)}
                      disabled={isSubmitting || !isSupabaseConfigured || isAuthLoading}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="sign-up-password">비밀번호</Label>
                    <Input
                      id="sign-up-password"
                      type="password"
                      autoComplete="new-password"
                      value={signUpPassword}
                      onChange={(event) => setSignUpPassword(event.target.value)}
                      disabled={isSubmitting || !isSupabaseConfigured || isAuthLoading}
                    />
                  </div>
                  <Button
                    className="w-full"
                    variant="secondary"
                    onClick={handleSignUp}
                    disabled={
                      isSubmitting ||
                      !isSupabaseConfigured ||
                      isAuthLoading ||
                      isEmailActionCoolingDown
                    }
                  >
                    {isEmailActionCoolingDown
                      ? `회원가입 대기 (${remainingCooldownSeconds}s)`
                      : "회원가입"}
                  </Button>
                  <p className="text-muted-foreground text-xs">
                    같은 이메일로 연속 요청하면 Supabase 메일 발송 제한에 걸릴 수 있어요.
                    이미 가입했다면 로그인 탭을 사용해 주세요.
                  </p>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader className="space-y-4">
              <div className="space-y-1">
                <CardTitle>QR 코드 만들기</CardTitle>
                <p className="text-sm text-muted-foreground">
                  로그인 계정: {session.user.email}
                </p>
              </div>
              <Button variant="outline" onClick={handleSignOut}>
                로그아웃
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="source-text">텍스트 / URL</Label>
                <Input
                  id="source-text"
                  placeholder="https://example.com"
                  value={sourceText}
                  onChange={(event) => setSourceText(event.target.value)}
                  maxLength={2000}
                />
              </div>
              <Button className="w-full" onClick={handleGenerateQr} disabled={isGenerating}>
                {isGenerating ? "생성 중..." : "QR 코드 생성"}
              </Button>

              {qrError && (
                <Alert variant="destructive">
                  <AlertTitle>생성 실패</AlertTitle>
                  <AlertDescription>{qrError}</AlertDescription>
                </Alert>
              )}

              {qrPersistMessage && (
                <Alert>
                  <AlertTitle>저장 상태</AlertTitle>
                  <AlertDescription>{qrPersistMessage}</AlertDescription>
                </Alert>
              )}

              {qrDataUrl && (
                <div className="space-y-3">
                  <Image
                    src={qrDataUrl}
                    alt="생성된 QR 코드"
                    width={360}
                    height={360}
                    unoptimized
                    className="mx-auto rounded-lg border bg-white p-3"
                  />
                  <a
                    href={qrDataUrl}
                    download="qr-code.png"
                    className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-8 w-full items-center justify-center rounded-lg px-3 text-sm font-medium transition-colors"
                  >
                    PNG 다운로드
                  </a>
                </div>
              )}

              <div className="space-y-2">
                <h3 className="text-sm font-medium">최근 생성 기록</h3>
                {qrHistories.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    아직 저장된 QR 생성 기록이 없습니다.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {qrHistories.map((history) => (
                      <li key={history.id} className="space-y-2 rounded-md border p-2 text-sm">
                        <p className="truncate">{history.source_text}</p>
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-muted-foreground text-xs">
                            {new Date(history.created_at).toLocaleString("ko-KR")}
                          </p>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => handleDeleteQrHistory(history.id)}
                            disabled={isDeletingQrId === history.id}
                          >
                            {isDeletingQrId === history.id ? "삭제 중..." : "삭제"}
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </CardContent>
          </Card>
        )}
      </section>
    </main>
  );
}
