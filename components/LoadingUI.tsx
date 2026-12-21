import styles from './LoadingUI.module.css';

export function ProgressBar({fixed=false}:{fixed?:boolean}) {
  return <div className={styles.progress+(fixed?' '+styles.fixed:'')} role="progressbar" aria-label="Loading"/>;
}
export function SkeletonBlock({width='100%',height=12}:{width?:string|number;height?:string|number}) {
  return <span aria-hidden="true" className={styles.block} style={{width,height}}/>;
}
function Lines({count=3}:{count?:number}) {
  return <div className={styles.lines}>{Array.from({length:count},(_,i)=><SkeletonBlock key={i} width={i%3===2?'55%':i%3===1?'82%':'100%'}/>)}</div>;
}
export function OfferTileSkeleton() {
  return <div aria-hidden="true" className={'card '+styles.tile}><SkeletonBlock height={130}/><Lines count={3}/><SkeletonBlock width="55%" height={22}/><SkeletonBlock height={32}/><SkeletonBlock height={32}/></div>;
}
function ComparisonSkeleton() {
  return <div aria-hidden="true" className={'card '+styles.comparison}>
    <div className={styles.row}><div className={styles.picture}><SkeletonBlock height={140}/></div><div style={{flex:1,minWidth:0}}><Lines count={6}/></div></div>
    <div className={styles.lines}><SkeletonBlock height={26} width="85%"/><Lines/></div>
    <div className={styles.offers}>{Array.from({length:4},(_,i)=><div key={i} className={styles.offer}><SkeletonBlock height={18}/><SkeletonBlock width="65%"/><SkeletonBlock height={18}/></div>)}</div>
    <div className={styles.lines}><SkeletonBlock height={20}/><SkeletonBlock height={36}/><SkeletonBlock height={36}/></div>
  </div>;
}
export function ResultsSkeleton({grid=false,count,label='Loading products'}:{grid?:boolean;count?:number;label?:string}) {
  return <section aria-busy="true" aria-label={label}>
    <span role="status" className={styles.sr}>{label}</span>
    <div className={grid?styles.grid:styles.results}>{Array.from({length:count??(grid?8:4)},(_,i)=>grid?<OfferTileSkeleton key={i}/>:<ComparisonSkeleton key={i}/>)}</div>
  </section>;
}
export function PendingRows({label='Loading',count=3}:{label?:string;count?:number}) {
  return <div className={styles.inline} aria-busy="true"><ProgressBar/><span role="status" className={styles.sr}>{label}</span>
    {Array.from({length:count},(_,i)=><div key={i} className={styles.row} aria-hidden="true"><SkeletonBlock width={38} height={38}/><div style={{flex:1,minWidth:0}}><Lines count={2}/></div></div>)}
  </div>;
}
export function HistorySkeleton({compact=false}:{compact?:boolean}) {
  return <div className={styles.stack} style={{padding:8}} aria-busy="true"><ProgressBar/><span role="status" className={styles.sr}>Loading price history</span>
    {!compact&&<div className={styles.row}><SkeletonBlock width={80} height={80}/><div style={{flex:1}}><Lines/></div></div>}
    <Lines count={2}/><SkeletonBlock height={compact?100:165}/>
  </div>;
}
function SidebarSkeleton() {return <aside aria-hidden="true" className={'card '+styles.side}>{Array.from({length:10},(_,i)=><SkeletonBlock key={i} width={i%2?'75%':'90%'} height={16}/>)}</aside>;}
export function PageSkeleton({kind='home',grid=false}:{kind?:'home'|'grocery'|'search'|'product';grid?:boolean}) {
  return <div className={'container container--wide '+styles.page} aria-busy="true">
    <ProgressBar fixed/>
    {kind==='grocery'?<>
      <div className={styles.hero}><div className={styles.stack}><SkeletonBlock width="30%" height={18}/><SkeletonBlock height={36}/><SkeletonBlock width="80%" height={36}/><Lines count={2}/><SkeletonBlock height={52}/><SkeletonBlock width="35%" height={32}/></div><SkeletonBlock height={250}/></div>
      <div className={styles.layout}><SidebarSkeleton/><div className={styles.stack}><SkeletonBlock width="45%" height={26}/><SkeletonBlock height={52}/><ResultsSkeleton grid={grid}/></div></div>
    </>:kind==='search'?<div className={styles.layout}><SidebarSkeleton/><div className={styles.stack}><SkeletonBlock width="45%" height={26}/><ResultsSkeleton grid/></div></div>
    :kind==='product'?<div className={styles.product}><SkeletonBlock height={360}/><div className={styles.stack}><SkeletonBlock height={32}/><Lines count={4}/><SkeletonBlock width="45%" height={30}/><SkeletonBlock height={44}/><ResultsSkeleton grid count={3}/></div></div>
    :<><div className={styles.hero}><div className={styles.stack}><SkeletonBlock width="35%" height={18}/><SkeletonBlock height={45}/><SkeletonBlock width="70%" height={45}/><Lines count={2}/><SkeletonBlock height={52}/></div><div className="card" style={{padding:16}}><PendingRows count={5} label="Loading trends"/></div></div><ResultsSkeleton grid/></>}
  </div>;
}
