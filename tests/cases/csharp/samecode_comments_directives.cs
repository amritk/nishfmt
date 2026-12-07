namespace N
{
        /// <summary>
        /// A class.   
        /// </summary>
        class C
        {
            #region Members   
            /* a block
               comment */
            int x; // trailing   
            #endregion

#if NOTDEFINED
   

#endif
            void M()
            {
                var y = x; // after
            }
        }
}
