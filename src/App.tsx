import React, { useState, useRef, useEffect } from 'react';
import { Upload, Play, Settings, Subtitles, Languages } from 'lucide-react';
import { translateAudio } from './lib/translation';

const blobToBase64 = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const base64data = (reader.result as string).split(',')[1];
      resolve(base64data);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
};

export default function App() {
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLiveTranslateOn, setIsLiveTranslateOn] = useState(false);
  
  const [caption, setCaption] = useState<string>('');
  const captionTimeoutRef = useRef<number | null>(null);
  
  // Settings
  const [fontSize, setFontSize] = useState<number>(32);
  const [color, setColor] = useState<string>('#FFFF00');
  const [fontFamily, setFontFamily] = useState<string>('sans-serif');

  // Audio Processing Refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const streamDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const intervalRef = useRef<number | null>(null);
  
  const isTranslatingRef = useRef(isLiveTranslateOn);
  useEffect(() => {
     isTranslatingRef.current = isLiveTranslateOn;
  }, [isLiveTranslateOn]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      const url = URL.createObjectURL(file);
      setVideoUrl(url);
      setCaption('');
      setIsPlaying(false);
    }
  };

  const setupAudioGraph = async () => {
    if (!videoRef.current) return;
    
    // Ensure existing context is closed if we're re-initializing
    if (audioCtxRef.current) {
        if (audioCtxRef.current.state === 'suspended') {
            await audioCtxRef.current.resume();
            return;
        }
        return;
    }

    try {
      console.log("Initializing Audio Graph...");
      const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioContextCtor();
      audioCtxRef.current = ctx;
      
      const source = ctx.createMediaElementSource(videoRef.current);
      sourceNodeRef.current = source;
      
      const dest = ctx.createMediaStreamDestination();
      streamDestRef.current = dest;
      
      source.connect(dest);
      source.connect(ctx.destination);
      
      const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const mimeType = types.find(t => MediaRecorder.isTypeSupported(t)) || '';
      console.log(`Using MimeType for recording: ${mimeType}`);
      
      if (!mimeType) {
          throw new Error("Trình duyệt không hỗ trợ các định dạng ghi âm yêu cầu.");
      }
      
      const recorder = new MediaRecorder(dest.stream, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = async (e) => {
        if (e.data.size > 0 && isTranslatingRef.current) {
           processChunk(e.data);
        }
      };
      
      if (ctx.state === 'suspended') {
          await ctx.resume();
      }
      console.log("Audio Graph initialized successfully.");
    } catch (err) {
      console.error("Failed to setup audio graph:", err);
    }
  };

  const [isApiCalling, setIsApiCalling] = useState(false);
  const isProcessingRef = useRef(false);

  const processChunk = async (blob: Blob) => {
    if (isProcessingRef.current) {
        console.warn("Skipping chunk - already processing another one.");
        return; 
    }
    
    try {
      isProcessingRef.current = true;
      setIsApiCalling(true);
      console.log(`Processing audio chunk (${(blob.size/1024).toFixed(1)} KB)...`);
      const b64 = await blobToBase64(blob);
      const translatedData = await translateAudio(b64, blob.type || 'audio/webm');
      
      if (translatedData) {
        console.log("Translation Result:", translatedData);
        setCaption(translatedData);
        if (captionTimeoutRef.current) clearTimeout(captionTimeoutRef.current);
        captionTimeoutRef.current = window.setTimeout(() => {
            setCaption('');
        }, 4000);
      } else {
        console.log("Translation returned empty result (likely no speech detected).");
      }
    } catch (err) {
      console.error("Chunk processing error:", err);
    } finally {
      isProcessingRef.current = false;
      setIsApiCalling(false);
    }
  };

  const startRecordingLoop = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    
    if (audioCtxRef.current?.state === 'suspended') {
      audioCtxRef.current.resume();
    }

    if (recorder.state === 'inactive') {
      recorder.start();
    }

    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = window.setInterval(() => {
        if (recorder.state === 'recording') {
            recorder.stop();
            recorder.start();
        } else if (recorder.state === 'inactive') {
            recorder.start();
        }
    }, 6000); 
  };

  const stopRecordingLoop = () => {
    if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
    }
  };

  const handlePlay = () => {
    setIsPlaying(true);
  };

  const handlePause = () => {
    setIsPlaying(false);
  };

  useEffect(() => {
    const init = async () => {
        if (isPlaying && isLiveTranslateOn) {
            await setupAudioGraph();
            startRecordingLoop();
        } else {
            stopRecordingLoop();
        }
    };
    init();
    return () => stopRecordingLoop();
  }, [isPlaying, isLiveTranslateOn]);

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      if (captionTimeoutRef.current) clearTimeout(captionTimeoutRef.current);
    };
  }, [videoUrl]);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 font-sans relative overflow-hidden flex flex-col">
        {/* Header Navigation */}
        <nav className="absolute top-0 left-0 right-0 h-16 bg-gradient-to-b from-black/80 to-transparent flex items-center justify-between px-8 z-50 pointer-events-auto">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center shadow-[0_0_15px_rgba(79,70,229,0.5)]">
                <Languages className="w-5 h-5 text-white" />
              </div>
              <span className="text-xl font-bold tracking-tight uppercase">LiveTran <span className="text-indigo-400">AI</span></span>
            </div>
            
            <div className="flex items-center gap-6 text-sm font-medium text-zinc-400">
                <span className="flex items-center gap-2"><span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span> Tự động nhận diện</span>
                <div className="h-4 w-px bg-zinc-800"></div>
                <span className="text-zinc-200 hidden md:inline">Dịch sang: Tiếng Việt</span>
                <label className="cursor-pointer px-4 py-1.5 bg-zinc-800 border border-zinc-700 rounded-full hover:bg-zinc-700 text-zinc-200 transition-colors flex items-center gap-2">
                    <Upload size={16} />
                    Upload Video
                    <input type="file" accept="video/*" className="hidden" onChange={handleFileUpload} />
                </label>
            </div>
        </nav>

        {/* Main Content Layout */}
        <main className="flex-1 flex flex-col lg:flex-row pt-16 h-full relative z-0">
            {/* Left: Video Area */}
            <div className="relative flex-1 bg-black flex items-center justify-center group overflow-hidden">
                {/* Dark Overlay for focus */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/40 pointer-events-none z-0"></div>

                {videoUrl ? (
                    <>
                    <video 
                        ref={videoRef} 
                        src={videoUrl} 
                        controls 
                        crossOrigin="anonymous"
                        className="w-full h-full object-contain relative z-10"
                        onPlay={handlePlay}
                        onPause={handlePause}
                        onSeeking={handlePause}
                        onSeeked={() => { if(!videoRef.current?.paused) handlePlay(); }}
                    />
                    
                    {/* Subtitle Overlay */}
                    {caption && isLiveTranslateOn && (
                        <div className="absolute bottom-32 left-1/2 -translate-x-1/2 w-[80%] flex flex-col items-center gap-4 z-20 pointer-events-none transition-all duration-300">
                            <div className="text-center">
                                <p 
                                    className="font-bold tracking-wide leading-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]"
                                    style={{ 
                                        fontSize: `${fontSize}px`, 
                                        color: color, 
                                        fontFamily: fontFamily,
                                        textShadow: '0 2px 10px rgba(0,0,0,0.8), 2px 2px 0 #000, -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 0 2px 0 #000, 2px 0 0 #000, 0 -2px 0 #000, -2px 0 0 #000'
                                    }}
                                >
                                    {caption}
                                </p>
                            </div>
                        </div>
                    )}
                    </>
                ) : (
                    <div className="text-zinc-600 flex flex-col items-center select-none relative z-10">
                        <Play size={48} className="mb-4 opacity-20" />
                        <p>Select a video to begin playback</p>
                    </div>
                )}
            </div>

            {/* Right: Sidebar Settings */}
            <aside className="w-full lg:w-80 bg-zinc-900 border-l border-zinc-800 p-6 flex flex-col gap-8 overflow-y-auto relative z-20 pb-12 shadow-2xl">
                {/* Live Translation Settings */}
                <div>
                    <h3 className="text-sm font-semibold text-zinc-500 uppercase tracking-widest mb-6">Live Translation</h3>
                    
                    <p className="text-sm text-zinc-400 leading-relaxed mb-4">
                        Tự động lắng nghe và sử dụng AI để dịch sang Tiếng Việt theo thời gian thực.
                    </p>

                    <div className="pt-4 border-t border-zinc-800">
                        <div className="flex items-center justify-between">
                            <span className="text-sm text-zinc-300">Dịch thời gian thực</span>
                            <button 
                                onClick={() => setIsLiveTranslateOn(!isLiveTranslateOn)}
                                className={`w-10 h-5 rounded-full relative transition-colors duration-200 focus:outline-none ${isLiveTranslateOn ? 'bg-indigo-600' : 'bg-zinc-700'}`}
                                aria-pressed={isLiveTranslateOn}
                            >
                                <div className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all duration-200 ${isLiveTranslateOn ? 'right-1' : 'left-1'}`}></div>
                            </button>
                        </div>
                        <p className="text-[10px] text-zinc-500 mt-2">Chế độ 'Nói tới đâu dịch tới đó' {isLiveTranslateOn ? 'đang bật' : 'đang tắt'}. <br/>Đã tối ưu nhịp ổn định (6s/lượt) chống khóa API.</p>
                    </div>
                    
                    <div className={`transition-all duration-300 overflow-hidden ${isLiveTranslateOn && isPlaying ? 'max-h-12 opacity-100 mt-4' : 'max-h-0 opacity-0 mt-0'}`}>
                        <div className="flex items-center gap-2 text-xs text-indigo-400 bg-indigo-500/10 p-2 text-center justify-center rounded border border-indigo-500/20">
                            <span className="relative flex h-2 w-2">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-500"></span>
                            </span>
                            {isApiCalling ? 'Đang phân tích và dịch...' : 'Đang lắng nghe...'}
                        </div>
                    </div>
                    
                    <div className="mt-4 p-3 bg-zinc-800/40 rounded-lg border border-zinc-700/50">
                        <p className="text-[9px] text-zinc-500 uppercase tracking-widest font-bold mb-1">Mẹo ổn định API</p>
                        <p className="text-[10px] text-zinc-400 leading-normal">
                            Để tránh lỗi "Quota Exceeded", bạn có thể cấu hình <b>VITE_GROQ_API_KEY</b> hoặc <b>VITE_DEEPGRAM_API_KEY</b> trong phần Secrets.
                        </p>
                    </div>
                </div>

                {/* Appearance Settings */}
                <div className="border-t border-zinc-800 pt-6">
                    <h3 className="text-sm font-semibold text-zinc-500 uppercase tracking-widest mb-6">Cấu hình Phụ đề</h3>

                    <div className="space-y-8">
                        {/* Font Family Select */}
                        <div>
                            <label className="text-xs text-zinc-500 block mb-3 font-semibold tracking-wider">PHÔNG CHỮ</label>
                            <select 
                                value={fontFamily}
                                onChange={(e) => setFontFamily(e.target.value)}
                                className="w-full bg-zinc-800 border border-zinc-700 text-zinc-100 rounded text-sm font-medium px-3 py-2 focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-shadow cursor-pointer appearance-none"
                            >
                                <option value="sans-serif">Sans Serif</option>
                                <option value="serif">Serif</option>
                                <option value="monospace">Monospace</option>
                                <option value="Arial, sans-serif">Arial</option>
                                <option value="'Courier New', Courier, monospace">Courier New</option>
                            </select>
                        </div>

                        {/* Font Size Slider */}
                        <div>
                            <div className="flex justify-between items-center mb-3">
                                <label className="text-xs text-zinc-500 font-semibold tracking-wider">KÍCH THƯỚC</label>
                                <span className="text-xs text-indigo-400">{fontSize}px</span>
                            </div>
                            <input 
                                type="range" 
                                min="16" max="64" step="2"
                                value={fontSize} 
                                onChange={(e) => setFontSize(Number(e.target.value))}
                                className="w-full accent-indigo-600 bg-zinc-800 h-1 rounded-full appearance-none outline-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:border-4 [&::-webkit-slider-thumb]:border-indigo-600 [&::-webkit-slider-thumb]:rounded-full hover:[&::-webkit-slider-thumb]:shadow-lg shadow-indigo-500/50"
                            />
                        </div>

                        {/* Color Picker */}
                        <div>
                            <label className="text-xs text-zinc-500 block mb-3 font-semibold tracking-wider">MÀU SẮC</label>
                            <div className="flex gap-3">
                                {['#FFFFFF', '#FFD700', '#00FFCC', '#FF66CC'].map(c => (
                                    <button
                                        key={c}
                                        onClick={() => setColor(c)}
                                        className={`w-8 h-8 rounded-full border-2 transition-transform hover:scale-110 ${color === c ? 'border-indigo-500 scale-110' : 'border-transparent'}`}
                                        style={{ backgroundColor: c, boxShadow: color === c ? '0 0 10px rgba(79,70,229,0.5)' : 'none' }}
                                        aria-label={`Select color ${c}`}
                                    />
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </aside>
        </main>

        {/* Bottom Status Bar */}
        <div className="absolute bottom-0 left-0 right-0 h-6 bg-indigo-900/20 flex items-center justify-between px-8 text-[10px] text-indigo-300 font-mono z-50 pointer-events-none border-t border-indigo-500/10 backdrop-blur-[2px]">
            <div className="flex items-center">
                <span className="mr-6">EN-VI ENGINE V2.4</span>
                <span className="text-green-400 flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse"></span> CONNECTED</span>
            </div>
            <span className="text-zinc-500 text-right">FPS: 60 | GPU ACCELERATED</span>
        </div>
    </div>
  );
}

