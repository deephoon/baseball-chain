// 서버 전용 OBP 데이터(chain-ref + bat-ref 결합본). 빌드 때 JSON을 읽어 서버 번들에만 둠
// 브라우저 컴포넌트는 이 파일을 가져오지 않음(약 0.5 MB JSON이 클라이언트 번들에 실리는 것 방지)

import "server-only";
import batRef from "@/public/data/bat-ref.json";
import chainRef from "@/public/data/chain-ref.json";
import { joinObp, type BatRefFile, type ChainRefFile } from "./obp";

export const OBP = joinObp(chainRef as unknown as ChainRefFile, batRef as unknown as BatRefFile);
